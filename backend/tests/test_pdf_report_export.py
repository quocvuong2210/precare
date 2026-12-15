from datetime import date, datetime, timezone
from decimal import Decimal
import uuid
from unittest.mock import MagicMock

from fastapi import HTTPException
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
from app.core.exceptions import RecordAccessError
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
from app.api.records import export_record_pdf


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


def _seed_clinical_record(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.pdf@precare.vn",
        password_hash="hashed",
        full_name="BS. Nguyen Van A",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="patient.pdf@precare.vn",
        password_hash="hashed",
        full_name="Tran Thi B",
        role="pregnant_woman",
        is_active=True,
    )
    other_patient = User(
        id=uuid.uuid4(),
        email="other.pdf@precare.vn",
        password_hash="hashed",
        full_name="Le Thi C",
        role="pregnant_woman",
        is_active=True,
    )
    db_session.add_all([doctor, patient, other_patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor.id,
        lmp=date(2026, 1, 1),
        edd=date(2026, 10, 8),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    checkup = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        doctor_id=doctor.id,
        checkup_date=date(2026, 7, 20),
        gestational_age_days=200,
        weight_kg=Decimal("58.5"),
        blood_pressure_systolic=115,
        blood_pressure_diastolic=75,
        notes="Thai nhi phat trien on dinh",
        is_deleted=False,
    )
    db_session.add(checkup)
    db_session.commit()

    bio = BiometricData(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        checkup_id=checkup.id,
        gestational_age_days=200,
        bpd=Decimal("73.0"),
        hc=Decimal("265.0"),
        ac=Decimal("242.0"),
        fl=Decimal("54.0"),
        efw=Decimal("1250.0"),
        status="verified",
        is_deleted=False,
    )
    db_session.add(bio)
    db_session.commit()

    analysis = AnalysisResult(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        checkup_id=checkup.id,
        biometric_data_id=bio.id,
        model_version="racanet-v1.0",
        rules_version="hadlock-intergrowth-v1.0",
        efw_zscore=Decimal("0.15"),
        efw_percentile=Decimal("55.96"),
        anomaly_probability=Decimal("0.0820"),
        warning_level="green",
        explanation_doctor="Các chỉ số sinh trắc trong giới hạn bình thường.",
        explanation_patient="Thai nhi phát triển ổn định.",
        disclaimer_text="Kết quả hỗ trợ quyết định lâm sàng, không thay thế chẩn đoán bác sĩ.",
        analyzed_at=datetime.now(timezone.utc),
    )
    db_session.add(analysis)
    db_session.commit()

    return doctor, patient, other_patient, profile


def test_generate_pregnancy_report_pdf_bytes(db_session):
    _, _, _, profile = _seed_clinical_record(db_session)
    report_id = uuid.uuid4()

    pdf_bytes, trajectory = generate_pregnancy_report_pdf(
        db=db_session,
        pregnancy_profile_id=profile.id,
        report_id=report_id,
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
    )

    assert isinstance(pdf_bytes, bytes)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1000
    assert trajectory.pregnancy_profile_id == profile.id
    assert len(trajectory.measurements) == 1


def test_export_record_pdf_api_minio_upload_and_idor(db_session, monkeypatch):
    doctor, patient, other_patient, profile = _seed_clinical_record(db_session)

    mock_storage = MagicMock()
    expected_key = f"clinical-reports/{patient.id}/{profile.id}/mock.pdf"
    mock_storage.upload_clinical_report_pdf.return_value = expected_key
    mock_storage.generate_presigned_view_url.return_value = (
        f"http://localhost:9000/precare-paraclinical-docs/{expected_key}?X-Amz-Signature=abc"
    )
    monkeypatch.setattr("app.api.records.storage_service", mock_storage)

    # 1. IDOR: other_patient must be rejected with 403
    with pytest.raises(RecordAccessError) as exc_403:
        export_record_pdf(
            record_id=profile.id,
            payload=ReportExportRequest(),
            request=MagicMock(),
            db=db_session,
            current_user=other_patient,
        )
    assert exc_403.value.status_code == 403

    # 2. Missing profile -> 404
    with pytest.raises(RecordAccessError) as exc_404:
        export_record_pdf(
            record_id=uuid.uuid4(),
            payload=ReportExportRequest(),
            request=MagicMock(),
            db=db_session,
            current_user=doctor,
        )
    assert exc_404.value.status_code == 404

    # 3. Doctor exports PDF -> uploads to MinIO & returns presigned URL
    res = export_record_pdf(
        record_id=profile.id,
        payload=ReportExportRequest(standard="intergrowth_21st", version=DEFAULT_VERSION, expires_in_seconds=900),
        request=None,
        db=db_session,
        current_user=doctor,
    )
    assert res.pregnancy_profile_id == profile.id
    assert res.patient_id == patient.id
    assert res.storage_key == expected_key
    assert res.download_url.startswith("http://localhost:9000/")
    assert res.expires_in_seconds == 900
    assert res.file_size_bytes > 1000
    mock_storage.upload_clinical_report_pdf.assert_called_once()
    mock_storage.generate_presigned_view_url.assert_called_once_with(
        storage_key=expected_key,
        expires_in_seconds=900,
    )

    # 4. Storage failure -> 503
    mock_storage.upload_clinical_report_pdf.side_effect = RuntimeError("MinIO down")
    with pytest.raises(HTTPException) as exc_503:
        export_record_pdf(
            record_id=profile.id,
            payload=ReportExportRequest(),
            request=MagicMock(),
            db=db_session,
            current_user=doctor,
        )
    assert exc_503.value.status_code == 503


def test_pdf_report_contains_all_5_charts_percentile_labels_and_maternal_vitals(db_session):
    import pymupdf

    doctor, patient, _, profile = _seed_clinical_record(db_session)

    # Add a vitals-only checkup without BiometricData
    vitals_only_chk = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        doctor_id=doctor.id,
        checkup_date=date(2026, 7, 15),
        gestational_age_days=196,
        weight_kg=Decimal("58.5"),
        blood_pressure_systolic=115,
        blood_pressure_diastolic=75,
        notes="Kham thai dinh ky - chua sieu am",
        is_deleted=False,
    )
    db_session.add(vitals_only_chk)
    db_session.commit()

    pdf_bytes, _ = generate_pregnancy_report_pdf(
        db=db_session,
        pregnancy_profile_id=profile.id,
        report_id=uuid.uuid4(),
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
    )

    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        assert doc.page_count >= 3
        full_text = "\n".join(page.get_text("text") for page in doc)
    finally:
        doc.close()

    for token in ("EFW", "BPD", "HC", "AC", "FL", "P97", "P90", "P50", "P10", "P3"):
        assert token in full_text

    assert "58.5" in full_text
    assert "115/75" in full_text
    assert "Kham thai dinh ky - chua sieu am" in full_text
    assert "#1" in full_text
    assert "#2" in full_text


def test_pdf_report_handles_zero_checkups_cleanly(db_session):
    import pymupdf

    doctor = User(
        id=uuid.uuid4(),
        email="doc.empty@precare.vn",
        password_hash="hashed",
        full_name="BS. Empty",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="pat.empty@precare.vn",
        password_hash="hashed",
        full_name="Patient Empty",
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
    )
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        assert doc.page_count >= 3
    finally:
        doc.close()


def test_pdf_report_escapes_xml_special_chars_in_notes(db_session):
    import pymupdf

    doctor, _, _, profile = _seed_clinical_record(db_session)
    special_notes = "EFW<P10 & AFI<5cm (fetal<3rd)"
    chk = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        doctor_id=doctor.id,
        checkup_date=date(2026, 7, 25),
        gestational_age_days=205,
        weight_kg=Decimal("59.0"),
        blood_pressure_systolic=110,
        blood_pressure_diastolic=70,
        notes=special_notes,
        is_deleted=False,
    )
    db_session.add(chk)
    db_session.commit()

    pdf_bytes, _ = generate_pregnancy_report_pdf(
        db=db_session,
        pregnancy_profile_id=profile.id,
        report_id=uuid.uuid4(),
        standard="intergrowth_21st",
        version=DEFAULT_VERSION,
    )
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        full_text = "\n".join(page.get_text("text") for page in doc)
    finally:
        doc.close()

    assert "EFW<P10 & AFI<5cm (fetal<3rd)" in full_text
