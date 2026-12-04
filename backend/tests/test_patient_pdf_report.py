from datetime import date, datetime, timezone
from decimal import Decimal
import uuid
from unittest.mock import MagicMock

from fastapi import HTTPException
import pymupdf
import pytest
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(type_, compiler, **kw):
    return "JSON"


from app.api.records import download_record_pdf, export_record_pdf
from app.core.database import Base
from app.models.analysis_result import AnalysisResult
from app.models.audit_log import AuditLog
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.deletion_request import DeletionRequest
from app.models.growth_reference import GrowthReference
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User
from app.schemas.report import ReportExportRequest
from app.services.growth_reference_seeder import DEFAULT_VERSION, seed_growth_references
from app.services.pdf_report_service import generate_pregnancy_report_pdf


@pytest.fixture()
def db_session():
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
            AuditLog.__table__,
        ],
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    seed_growth_references(session)
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _seed_patient_record(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.prc87@precare.vn",
        password_hash="hashed",
        full_name="BS. Tran Minh",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="mom.prc87@precare.vn",
        password_hash="hashed",
        full_name="Nguyen Thi Lan",
        role="pregnant_woman",
        is_active=True,
    )
    db_session.add_all([doctor, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor.id,
        lmp=date(2026, 1, 10),
        edd=date(2026, 10, 17),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    chk = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        doctor_id=doctor.id,
        checkup_date=date(2026, 7, 25),
        gestational_age_days=196,
        weight_kg=Decimal("58.0"),
        blood_pressure_systolic=110,
        blood_pressure_diastolic=70,
        notes="Uong du nuoc & theo doi thai may (<3 lan/gio thi di kham)",
        is_deleted=False,
    )
    db_session.add(chk)
    db_session.commit()

    bio = BiometricData(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        checkup_id=chk.id,
        gestational_age_days=196,
        bpd=Decimal("71.0"),
        hc=Decimal("260.0"),
        ac=Decimal("238.0"),
        fl=Decimal("52.0"),
        efw=Decimal("1150.0"),
        status="verified",
        verified_by=doctor.id,
        is_deleted=False,
    )
    db_session.add(bio)
    db_session.commit()

    analysis = AnalysisResult(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        checkup_id=chk.id,
        biometric_data_id=bio.id,
        model_version="racanet-v1.0",
        rules_version="hadlock-intergrowth-v1.0",
        efw_zscore=Decimal("0.20"),
        efw_percentile=Decimal("57.90"),
        anomaly_probability=Decimal("0.0650"),
        warning_level="green",
        explanation_doctor="DOC_ONLY_TOKEN: Z-score +0.20, Hadlock IV normal.",
        explanation_patient="Bé đang phát triển rất tốt và cân đối với tuổi thai.",
        disclaimer_text="Thông tin chỉ mang tính tham khảo, không thay thế tư vấn trực tiếp của bác sĩ.",
        analyzed_at=datetime.now(timezone.utc),
    )
    db_session.add(analysis)
    db_session.commit()

    return doctor, patient, profile


def test_patient_pdf_contains_friendly_summary_efw_chart_and_visit_advice(db_session):
    _, _, profile = _seed_patient_record(db_session)

    pdf_bytes, _ = generate_pregnancy_report_pdf(
        db=db_session,
        pregnancy_profile_id=profile.id,
        report_id=uuid.uuid4(),
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
        report_type="patient",
    )

    assert pdf_bytes.startswith(b"%PDF")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        full_text = "\n".join(page.get_text("text") for page in doc)
    finally:
        doc.close()

    assert "SỔ THEO DÕI TĂNG TRƯỞNG THAI NHI" in full_text
    assert "Bé đang phát triển rất tốt và cân đối với tuổi thai." in full_text
    assert "Uong du nuoc & theo doi thai may (<3 lan/gio thi di kham)" in full_text
    assert "LỜI DẶN THĂM KHÁM" in full_text
    assert "EFW" in full_text
    for label in ("P97", "P90", "P50", "P10", "P3"):
        assert label in full_text

    # Technical doctor-only details must not leak into patient PDF
    assert "DOC_ONLY_TOKEN" not in full_text
    assert "racanet-v1.0" not in full_text
    assert "hadlock-intergrowth-v1.0" not in full_text


def test_patient_pdf_handles_zero_checkups_and_no_analysis(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.empty87@precare.vn",
        password_hash="hashed",
        full_name="BS. Empty",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="mom.empty87@precare.vn",
        password_hash="hashed",
        full_name="Me Bau Moi",
        role="pregnant_woman",
        is_active=True,
    )
    db_session.add_all([doctor, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor.id,
        lmp=date(2026, 2, 1),
        edd=date(2026, 11, 8),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    pdf_bytes, _ = generate_pregnancy_report_pdf(
        db=db_session,
        pregnancy_profile_id=profile.id,
        report_id=uuid.uuid4(),
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
        report_type="patient",
    )
    assert pdf_bytes.startswith(b"%PDF")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        full_text = "\n".join(page.get_text("text") for page in doc)
    finally:
        doc.close()
    assert "Me Bau Moi" in full_text
    assert "LỜI DẶN THĂM KHÁM" in full_text


def test_records_export_pdf_role_based_report_type(db_session, monkeypatch):
    doctor, patient, profile = _seed_patient_record(db_session)

    mock_storage = MagicMock()
    mock_storage.upload_clinical_report_pdf.return_value = "clinical-reports/mock/report.pdf"
    mock_storage.generate_presigned_view_url.return_value = "http://localhost:9000/mock.pdf"
    monkeypatch.setattr("app.api.records.storage_service", mock_storage)

    # 1. Pregnant woman defaults to 'patient'
    res_patient = export_record_pdf(
        record_id=profile.id,
        payload=ReportExportRequest(),
        request=None,
        db=db_session,
        current_user=patient,
    )
    assert res_patient.report_type == "patient"

    # 2. Pregnant woman requesting 'doctor' -> 403
    with pytest.raises(HTTPException) as exc_403:
        export_record_pdf(
            record_id=profile.id,
            payload=ReportExportRequest(report_type="doctor"),
            request=None,
            db=db_session,
            current_user=patient,
        )
    assert exc_403.value.status_code == 403

    # 3. Doctor defaults to 'doctor'
    res_doc = export_record_pdf(
        record_id=profile.id,
        payload=ReportExportRequest(),
        request=None,
        db=db_session,
        current_user=doctor,
    )
    assert res_doc.report_type == "doctor"

    # 4. Doctor can also request 'patient'
    res_doc_patient = export_record_pdf(
        record_id=profile.id,
        payload=ReportExportRequest(report_type="patient"),
        request=None,
        db=db_session,
        current_user=doctor,
    )
    assert res_doc_patient.report_type == "patient"

    # 5. Download endpoint respects role default
    dl_resp = download_record_pdf(
        record_id=profile.id,
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
        report_type=None,
        db=db_session,
        current_user=patient,
    )
    assert dl_resp.media_type == "application/pdf"
