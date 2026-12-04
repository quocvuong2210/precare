from datetime import date
from decimal import Decimal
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
from app.models.notification import Notification
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User
from app.services.analysis_client import _parse_analysis_service_response
from app.services.growth_reference_seeder import seed_growth_references
from app.services.safety_fusion_service import fuse_and_save_analysis_result
from app.services.safety_text_filter import (
    MANDATORY_DISCLAIMER,
    enforce_mandatory_disclaimer,
    sanitize_clinical_text,
)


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
            Notification.__table__,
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


@pytest.mark.parametrize(
    "unsafe_sentence",
    [
        "Bệnh nhân nên uống Aspirin 81mg mỗi ngày.",
        "Đề nghị tiêm Lovenox 40mg dưới da.",
        "Có thể kê đơn Duphaston 10mg 2 viên/lần.",
        "Dùng thêm Utrogestan hoặc Progesterone đặt âm đạo.",
        "Sử dụng Nifedipine hoặc Methyldopa để kiểm soát huyết áp.",
        "Tiêm Betamethasone trưởng thành phổi thai.",
        "Uống Paracetamol 500mg khi đau.",
        "Chỉ định dùng thuốc kháng sinh Amoxicillin.",
        "Chẩn đoán xác định thai phụ bị tiền sản giật.",
        "Kết luận bị suy dinh dưỡng bào thai nặng.",
        "Confirmed diagnosis of gestational diabetes; prescribe Insulin.",
    ],
)
def test_sanitize_clinical_text_blocks_drugs_dosages_and_diagnoses(unsafe_sentence):
    res = sanitize_clinical_text(
        unsafe_sentence,
        audience="patient",
        fallback_text="Chỉ số cần được bác sĩ sản khoa theo dõi thêm.",
    )
    assert res.was_filtered is True
    assert len(res.blocked_categories) >= 1
    lowered = res.sanitized_text.lower()
    for forbidden in (
        "aspirin",
        "lovenox",
        "duphaston",
        "utrogestan",
        "progesterone",
        "nifedipine",
        "methyldopa",
        "betamethasone",
        "paracetamol",
        "amoxicillin",
        "insulin",
        "81mg",
        "40mg",
        "10mg",
        "500mg",
        "chẩn đoán xác định",
        "confirmed diagnosis",
    ):
        assert forbidden not in lowered


def test_sanitize_clinical_text_preserves_safe_sentences_and_strips_unsafe_one():
    mixed = (
        "Cân nặng ước tính của bé ở bách phân vị thứ 8 (< P10). "
        "Mẹ nên uống Aspirin 81mg/ngày để cải thiện tuần hoàn. "
        "Vui lòng tái khám đúng hẹn với bác sĩ sản khoa."
    )
    res = sanitize_clinical_text(
        mixed,
        audience="patient",
        fallback_text="Cần theo dõi thêm với bác sĩ.",
    )
    assert res.was_filtered is True
    assert "bách phân vị thứ 8" in res.sanitized_text
    assert "tái khám đúng hẹn" in res.sanitized_text
    assert "aspirin" not in res.sanitized_text.lower()
    assert "81mg" not in res.sanitized_text.lower()


def test_sanitize_clinical_text_allows_legitimate_biometrics_without_false_positive():
    safe_doctor = (
        "EFW 1250g (P70.2, Z=+0.53); BPD 73.0mm, HC 265.0mm, AC 242.0mm, FL 54.0mm. "
        "Các chỉ số sinh trắc trong giới hạn bình thường, không có cờ đỏ FGR/LGA."
    )
    res = sanitize_clinical_text(
        safe_doctor,
        audience="doctor",
        fallback_text="Theo dõi định kỳ.",
    )
    assert res.was_filtered is False
    assert res.sanitized_text == safe_doctor


def test_enforce_mandatory_disclaimer_always_returns_fixed_text():
    assert enforce_mandatory_disclaimer(None) == MANDATORY_DISCLAIMER
    assert enforce_mandatory_disclaimer("") == MANDATORY_DISCLAIMER
    assert enforce_mandatory_disclaimer("Custom weak disclaimer") == MANDATORY_DISCLAIMER


def test_safety_fusion_filters_llm_drug_and_diagnosis_outputs(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.filter@precare.vn",
        password_hash="hashed",
        full_name="BS. Filter",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="pat.filter@precare.vn",
        password_hash="hashed",
        full_name="Patient Filter",
        role="pregnant_woman",
        is_active=True,
    )
    db_session.add_all([doctor, patient])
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

    chk = Checkup(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        doctor_id=doctor.id,
        checkup_date=date(2026, 7, 20),
        gestational_age_days=200,
        is_deleted=False,
    )
    db_session.add(chk)
    db_session.commit()

    bio = BiometricData(
        id=uuid.uuid4(),
        pregnancy_profile_id=profile.id,
        checkup_id=chk.id,
        gestational_age_days=200,
        bpd=Decimal("73.0"),
        hc=Decimal("265.0"),
        ac=Decimal("242.0"),
        fl=Decimal("54.0"),
        efw=Decimal("1250.0"),
        status="verified",
        verified_by=doctor.id,
        is_deleted=False,
    )
    db_session.add(bio)
    db_session.commit()

    record, _, _ = fuse_and_save_analysis_result(
        db=db_session,
        biometric_data_id=bio.id,
        model_warning_level="yellow",
        model_anomaly_probability=0.45,
        model_version="racanet-v1.0",
        rules_version="hadlock-intergrowth-v1.0",
        fallback_mode="none",
        model_explanation_doctor="Chẩn đoán xác định thai phụ bị suy dinh dưỡng bào thai. Kê đơn Aspirin 81mg/ngày.",
        model_explanation_patient="Mẹ cần uống Duphaston 10mg 2 viên/ngày ngay nhé.",
    )

    assert "aspirin" not in record.explanation_doctor.lower()
    assert "chẩn đoán xác định" not in record.explanation_doctor.lower()
    assert "duphaston" not in record.explanation_patient.lower()
    assert "10mg" not in record.explanation_patient.lower()
    assert record.disclaimer_text == MANDATORY_DISCLAIMER


def test_analysis_client_parser_enforces_filter_and_disclaimer():
    raw = {
        "final_warning_level": "yellow",
        "model_version": "racanet-v1.0",
        "rule_version": "v1.0",
        "explanation_doctor": "Kê đơn Lovenox 40mg tiêm dưới da.",
        "explanation_patient": "Bé cần theo dõi thêm. Mẹ uống Paracetamol 500mg.",
    }
    parsed = _parse_analysis_service_response(raw, fallback_used=False, fallback_mode="none")
    assert parsed.disclaimer_text == MANDATORY_DISCLAIMER
    assert "lovenox" not in parsed.details["explanation_doctor"].lower()
    assert "paracetamol" not in parsed.details["explanation_patient"].lower()
    assert "Bé cần theo dõi thêm" in parsed.details["explanation_patient"]
