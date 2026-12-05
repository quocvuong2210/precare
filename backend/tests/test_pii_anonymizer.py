from datetime import date
from decimal import Decimal
import json
import uuid

import pytest
from sqlalchemy import create_engine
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
from app.services.pii_anonymizer import anonymize_pii, scrub_pii_text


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
        ],
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _seed_demo_and_terminated(session):
    doc = User(
        id=uuid.uuid4(),
        email="doc.demo@precare.vn",
        password_hash="hashed",
        full_name="BS. Demo",
        role="doctor",
        phone_number="0901234567",
        is_active=True,
    )
    active_mom = User(
        id=uuid.uuid4(),
        email="haiyen.le@gmail.com",
        password_hash="hashed",
        full_name="Le Hoang Hai Yen",
        role="pregnant_woman",
        phone_number="0911111111",
        is_active=True,
    )
    terminated_mom = User(
        id=uuid.uuid4(),
        email="hoangmai.le@example.com",
        password_hash="hashed",
        full_name="Le Hoang Mai",
        role="pregnant_woman",
        phone_number="0987654321",
        is_active=True,
    )
    session.add_all([doc, active_mom, terminated_mom])
    session.flush()

    active_prof = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=active_mom.id,
        primary_doctor_id=doc.id,
        lmp=date(2026, 1, 1),
        edd=date(2026, 10, 8),
        status="active",
        is_deleted=False,
        is_anonymized=False,
    )
    term_prof = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=terminated_mom.id,
        primary_doctor_id=doc.id,
        lmp=date(2026, 1, 1),
        edd=date(2026, 10, 8),
        status="terminated",
        is_deleted=False,
        is_anonymized=False,
    )
    session.add_all([active_prof, term_prof])
    session.flush()

    chk = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=term_prof.id,
        doctor_id=doc.id,
        checkup_date=date(2026, 5, 10),
        gestational_age_days=130,
        notes="Lien he BN qua SDT 0987654321 hoac CCCD 001098012345 va email hoangmai.le@example.com",
        is_deleted=False,
    )
    session.add(chk)
    session.flush()

    bio = BiometricData(
        id=uuid.uuid4(),
        pregnancy_profile_id=term_prof.id,
        checkup_id=chk.id,
        gestational_age_days=130,
        efw=Decimal("320.0"),
        status="verified",
        verified_by=doc.id,
        is_deleted=False,
    )
    up = UploadedFile(
        id=uuid.uuid4(),
        pregnancy_profile_id=term_prof.id,
        checkup_id=chk.id,
        uploaded_by=terminated_mom.id,
        file_url="scans/term/doc.pdf",
        file_name="doc.pdf",
        file_type="application/pdf",
        document_type="ultrasound_report",
        status="extracted",
        ocr_raw_payload={
            "raw_text": "Ho ten: Le Hoang Mai - SDT 0987654321 - EFW 320g",
        },
    )
    session.add_all([bio, up])
    session.commit()
    return active_mom, active_prof, terminated_mom, term_prof, chk, up


def test_scrub_pii_text_masks_phone_email_and_national_id():
    raw = "BN sdt 0987654321, CCCD 079195001234, email test.mom@gmail.com, EFW 1250g"
    cleaned = scrub_pii_text(raw)
    assert "0987654321" not in cleaned
    assert "079195001234" not in cleaned
    assert "test.mom@gmail.com" not in cleaned
    assert "EFW 1250g" in cleaned


def test_anonymize_pii_dry_run_does_not_mutate_db(db_session):
    active_mom, active_prof, terminated_mom, term_prof, _, _ = _seed_demo_and_terminated(db_session)

    report = anonymize_pii(db_session, scope="deleted_or_terminated", dry_run=True)
    assert report.dry_run is True
    assert report.profiles_targeted == 1
    assert report.profiles_anonymized == 0

    db_session.refresh(terminated_mom)
    db_session.refresh(term_prof)
    assert terminated_mom.email == "hoangmai.le@example.com"
    assert term_prof.is_anonymized is False
    assert active_mom.email == "haiyen.le@gmail.com"


def test_anonymize_pii_preserves_active_demo_and_exports_clean_research_json(db_session, tmp_path):
    active_mom, active_prof, terminated_mom, term_prof, chk, up = _seed_demo_and_terminated(db_session)
    export_file = tmp_path / "research_export.json"

    report = anonymize_pii(
        db_session,
        scope="deleted_or_terminated",
        dry_run=False,
        export_path=export_file,
    )

    assert report.dry_run is False
    assert report.profiles_anonymized == 1
    assert report.users_anonymized == 1
    assert export_file.exists()

    # Active Demo account must remain untouched
    db_session.refresh(active_mom)
    db_session.refresh(active_prof)
    assert active_mom.email == "haiyen.le@gmail.com"
    assert active_mom.full_name == "Le Hoang Hai Yen"
    assert active_prof.is_anonymized is False

    # Terminated profile & user must be anonymized and free of PII
    db_session.refresh(terminated_mom)
    db_session.refresh(term_prof)
    db_session.refresh(chk)
    db_session.refresh(up)
    assert term_prof.is_anonymized is True
    assert terminated_mom.email.endswith("@anonymized.precare.local")
    assert terminated_mom.phone_number is None
    assert "0987654321" not in (chk.notes or "")
    assert "0987654321" not in (up.ocr_raw_payload or {}).get("raw_text", "")

    exported = json.loads(export_file.read_text(encoding="utf-8"))
    assert len(exported["records"]) == 1
    assert "hoangmai.le@example.com" not in json.dumps(exported)
    assert "Le Hoang Mai" not in json.dumps(exported)
