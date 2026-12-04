from datetime import date, timedelta
from decimal import Decimal
import io
import time
import uuid

import pymupdf
from PIL import Image
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(type_, compiler, **kw):
    return "JSON"


from app.core.database import Base
from app.models.analysis_result import AnalysisResult
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.deletion_request import DeletionRequest
from app.models.growth_reference import GrowthReference
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User
from app.services.dashboard_service import get_doctor_dashboard_summary
from app.services.growth_reference_seeder import DEFAULT_VERSION, seed_growth_references
from app.services.growth_reference_service import clear_reference_cache
from app.services.ocr_extractor import OcrPipelineExtractor
from app.services.trajectory_service import get_pregnancy_trajectory


@pytest.fixture()
def db_session_and_engine():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(
        bind=engine,
        tables=[
            User.__table__,
            PregnancyProfile.__table__,
            UploadedFile.__table__,
            Checkup.__table__,
            BiometricData.__table__,
            GrowthReference.__table__,
            AnalysisResult.__table__,
        ],
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    seed_growth_references(session)
    try:
        yield session, engine
    finally:
        session.close()
        engine.dispose()


def _seed_benchmark_cohort(session, num_profiles: int = 30, visits_per_profile: int = 6):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.bench@precare.vn",
        password_hash="hashed",
        full_name="BS. Benchmark",
        role="doctor",
        is_active=True,
    )
    session.add(doctor)
    patients = []
    profiles = []
    for i in range(num_profiles):
        pat = User(
            id=uuid.uuid4(),
            email=f"pat.bench.{i}@precare.vn",
            password_hash="hashed",
            full_name=f"Patient {i}",
            role="pregnant_woman",
            is_active=True,
        )
        patients.append(pat)
        prof = PregnancyProfile(
            id=uuid.uuid4(),
            patient_id=pat.id,
            primary_doctor_id=doctor.id,
            lmp=date(2026, 1, 1),
            edd=date(2026, 10, 8),
            status="active",
        )
        profiles.append(prof)
    session.add_all(patients + profiles)
    session.flush()

    checkups = []
    bios = []
    for prof in profiles:
        for v in range(visits_per_profile):
            ga = 140 + v * 21
            chk = Checkup(
                id=uuid.uuid4(),
                pregnancy_profile_id=prof.id,
                doctor_id=doctor.id,
                checkup_date=date(2026, 5, 1) + timedelta(days=v * 21),
                gestational_age_days=ga,
                is_deleted=False,
            )
            checkups.append(chk)
            bios.append(
                BiometricData(
                    id=uuid.uuid4(),
                    pregnancy_profile_id=prof.id,
                    checkup_id=chk.id,
                    gestational_age_days=ga,
                    bpd=Decimal(f"{45.0 + v * 6:.1f}"),
                    hc=Decimal(f"{170.0 + v * 22:.1f}"),
                    ac=Decimal(f"{150.0 + v * 24:.1f}"),
                    fl=Decimal(f"{32.0 + v * 5:.1f}"),
                    efw=Decimal(f"{350.0 + v * 320:.1f}"),
                    status="verified",
                    verified_by=doctor.id,
                    is_deleted=False,
                )
            )
    session.add_all(checkups + bios)
    session.commit()
    return profiles


def test_benchmark_record_load_and_dashboard_under_2_seconds(db_session_and_engine):
    session, engine = db_session_and_engine
    profiles = _seed_benchmark_cohort(session, num_profiles=30, visits_per_profile=6)
    target_profile = profiles[0]

    clear_reference_cache()

    # Warm-up 1 call to populate LMS cache, then count SQL queries on growth_references
    get_pregnancy_trajectory(session, target_profile.id, metric="efw")

    growth_ref_queries = 0

    def _count_growth_ref_queries(conn, cursor, statement, parameters, context, executemany):
        nonlocal growth_ref_queries
        if "growth_references" in statement.lower():
            growth_ref_queries += 1

    event.listen(engine, "before_cursor_execute", _count_growth_ref_queries)
    try:
        t0 = time.perf_counter()
        for metric in ("efw", "bpd", "hc", "ac", "fl"):
            _, traj = get_pregnancy_trajectory(
                session,
                target_profile.id,
                metric=metric,
                standard="intergrowth_21st",
                version=DEFAULT_VERSION,
            )
            assert len(traj.measurements) == 6
        traj_elapsed = time.perf_counter() - t0

        t1 = time.perf_counter()
        summary = get_doctor_dashboard_summary(session, alerts_limit=8, queue_limit=8)
        dash_elapsed = time.perf_counter() - t1
    finally:
        event.remove(engine, "before_cursor_execute", _count_growth_ref_queries)

    assert summary.kpis.active_pregnancies_count == 30
    assert traj_elapsed < 2.0, f"5-metric trajectory load took {traj_elapsed:.3f}s (>= 2.0s)"
    assert dash_elapsed < 2.0, f"30-profile dashboard summary took {dash_elapsed:.3f}s (>= 2.0s)"
    # After initial warm-up, repeated EFW lookups hit cache (only uncached metrics query once)
    assert growth_ref_queries <= 5


def test_benchmark_ocr_pipeline_high_res_image_and_multipage_pdf_under_30_seconds():
    extractor = OcrPipelineExtractor()

    class _FastMockPaddleEngine:
        def ocr(self, img_np, cls=True):
            return [[
                [[[10, 10], [200, 10], [200, 30], [10, 30]], ("BPD: 73.0 mm  HC: 265.0 mm", 0.96)],
                [[[10, 40], [200, 40], [200, 60], [10, 60]], ("AC: 242.0 mm  FL: 54.0 mm  EFW: 1250 g", 0.95)],
            ]]

    extractor.set_ocr_engine(_FastMockPaddleEngine())

    # 1. Oversized 3200x4200 camera photo -> must downscale to <= 1600px and finish < 30s
    big_img = Image.new("RGB", (3200, 4200), color=(245, 245, 245))
    img_buf = io.BytesIO()
    big_img.save(img_buf, format="JPEG", quality=85)
    img_bytes = img_buf.getvalue()

    preprocessed = extractor.preprocess_image(img_bytes)
    assert max(preprocessed.size) <= 1600

    t0 = time.perf_counter()
    res_img = extractor.extract_ocr_pipeline(img_bytes, file_type="image/jpeg")
    img_elapsed = time.perf_counter() - t0
    assert img_elapsed < 30.0
    assert res_img["metadata"]["processing_time_ms"] < 30000
    assert "preprocess_ms" in res_img["metadata"]
    assert "ocr_ms" in res_img["metadata"]
    assert "73.0" in res_img["raw_text"]
    assert res_img["extracted_fields"].get("bpd_mm") == 73.0 or res_img["extracted_fields"].get("bpd") == 73.0

    # 2. 12-page scanned PDF -> capped to max_pages=10 and completes well under 30s
    doc = pymupdf.open()
    for i in range(12):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 72), f"Scan page {i + 1}")
    pdf_bytes = doc.tobytes()
    doc.close()

    t1 = time.perf_counter()
    res_pdf = extractor.extract_ocr_pipeline(pdf_bytes, file_type="application/pdf")
    pdf_elapsed = time.perf_counter() - t1
    assert pdf_elapsed < 30.0
    assert res_pdf["metadata"]["pages_processed"] == 10
