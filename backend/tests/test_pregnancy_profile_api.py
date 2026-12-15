# backend/tests/test_pregnancy_profile_api.py
import uuid
from datetime import date, timedelta
from decimal import Decimal
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.dialects.sqlite.base import SQLiteTypeCompiler

# Cho phép SQLite render kiểu JSONB của PostgreSQL trong môi trường test
if not hasattr(SQLiteTypeCompiler, "visit_JSONB"):
    SQLiteTypeCompiler.visit_JSONB = lambda self, type_, **kw: "JSON"

from app.core.database import Base
from app.models.user import User
from app.models.pregnancy_profile import PregnancyProfile
from app.models.audit_log import AuditLog
from app.models.checkup import Checkup
from app.models.biometric_data import BiometricData
from app.models.deletion_request import DeletionRequest
from app.models.uploaded_file import UploadedFile
from app.schemas.pregnancy_profile import (
    CreatePregnancyProfileRequest,
    UpdatePregnancyProfileRequest,
    UpdatePregnancyProfileStatusRequest,
    CalculateGestationalAgeRequest,
)
from app.api.pregnancy import (
    create_pregnancy_profile,
    get_active_pregnancy_profile,
    get_pregnancy_profile_detail,
    list_pregnancy_profiles,
    update_pregnancy_profile,
    update_pregnancy_profile_status,
    calculate_preview,
    get_eligible_patients,
    lookup_unassigned_pregnancy_profile,
    claim_pregnancy_profile,
)

# Thiết lập SQLite in-memory cho test
engine = create_engine("sqlite:///:memory:")
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.fixture(scope="function")
def db_session():
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture
def sample_users(db_session):
    patient1 = User(
        id=uuid.uuid4(),
        email="patient1@example.com",
        password_hash="hash1",
        full_name="Nguyen Thi A",
        role="pregnant_woman",
        phone_number="0912345678"
    )
    patient2 = User(
        id=uuid.uuid4(),
        email="patient2@example.com",
        password_hash="hash2",
        full_name="Le Thi B",
        role="pregnant_woman",
        phone_number="0987654321"
    )
    doctor = User(
        id=uuid.uuid4(),
        email="doctor@example.com",
        password_hash="hash3",
        full_name="BS. Tran Van B",
        role="doctor",
        phone_number="0909090909"
    )
    admin = User(
        id=uuid.uuid4(),
        email="admin@example.com",
        password_hash="hash4",
        full_name="System Admin",
        role="admin"
    )
    other_doctor = User(
        email="other.doctor@example.com",
        password_hash="unused",
        full_name="Doctor B",
        role="doctor",
    )
    db_session.add_all([patient1, patient2, doctor, other_doctor, admin])
    db_session.commit()
    return {
        "patient1": patient1, "patient2": patient2, "doctor": doctor,
        "other_doctor": other_doctor, "admin": admin,
    }


# ==============================================================================
# 1. TEST POST /api/v1/pregnancy-profiles (Khởi tạo hồ sơ thai kỳ)
# ==============================================================================

def test_patient_creates_profile_by_lmp(db_session, sample_users):
    patient = sample_users["patient1"]
    doctor = sample_users["doctor"]
    lmp_date = date.today() - timedelta(days=60)  # 60 ngày trước (~8 tuần 4 ngày)

    payload = CreatePregnancyProfileRequest(
        calculation_method="lmp",
        lmp=lmp_date,
        primary_doctor_id=doctor.id
    )

    response = create_pregnancy_profile(
        payload=payload,
        request=None,
        db=db_session,
        current_user=patient
    )

    assert response.success is True
    assert response.data.patient_id == patient.id
    assert response.data.primary_doctor_id == doctor.id
    assert response.data.lmp == lmp_date
    assert response.data.edd == lmp_date + timedelta(days=280)
    assert response.data.status == "active"
    assert response.data.current_gestational_age.days == 60
    assert response.data.current_gestational_age.weeks == 8
    assert response.data.current_gestational_age.remaining_days == 4
    assert response.data.current_gestational_age.formatted == "8w4d"
    assert response.data.current_gestational_age.trimester == 1

    # Kiểm tra audit log đã ghi
    log = db_session.query(AuditLog).filter(AuditLog.target_id == response.data.id).first()
    assert log is not None
    assert log.action == "CREATE_PROFILE"
    assert log.target_table == "pregnancy_profiles"


def test_create_profile_duplicate_active_rejected(db_session, sample_users):
    patient = sample_users["patient1"]
    lmp_date = date.today() - timedelta(days=60)

    # Tạo hồ sơ active thứ nhất
    payload = CreatePregnancyProfileRequest(
        calculation_method="lmp",
        lmp=lmp_date
    )
    create_pregnancy_profile(payload=payload, request=None, db=db_session, current_user=patient)

    # Cố tạo hồ sơ active thứ hai cho cùng thai phụ -> Phải báo lỗi 400
    with pytest.raises(HTTPException) as exc_info:
        create_pregnancy_profile(payload=payload, request=None, db=db_session, current_user=patient)

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["code"] == "ACTIVE_PROFILE_EXISTS"


def test_doctor_creates_profile_with_q1_ultrasound(db_session, sample_users):
    doctor = sample_users["doctor"]
    patient = sample_users["patient2"]
    us_date = date.today() - timedelta(days=14)

    payload = CreatePregnancyProfileRequest(
        patient_id=patient.id,
        calculation_method="q1_ultrasound",
        q1_ultrasound_date=us_date,
        q1_gestational_weeks=11,
        q1_gestational_days=3
    )

    with pytest.raises(HTTPException) as unassigned:
        create_pregnancy_profile(payload, None, db_session, doctor)
    assert unassigned.value.status_code == 404

    db_session.add(PregnancyProfile(
        patient_id=patient.id,
        primary_doctor_id=doctor.id,
        edd=date.today() - timedelta(days=30),
        status="completed",
    ))
    db_session.commit()

    response = create_pregnancy_profile(
        payload=payload,
        request=None,
        db=db_session,
        current_user=doctor
    )

    assert response.success is True
    assert response.data.patient_id == patient.id
    assert response.data.primary_doctor_id == doctor.id
    assert response.data.q1_gestational_weeks == 11
    assert response.data.q1_gestational_days == 3
    # GA at Q1 = 11*7 + 3 = 80 ngày.
    # EDD = us_date + (280 - 80) = us_date + 200 ngày
    assert response.data.edd == us_date + timedelta(days=200)
    # Tuổi thai hôm nay = 80 + 14 = 94 ngày (~13w3d)
    assert response.data.current_gestational_age.days == 94
    assert response.data.current_gestational_age.formatted == "13w3d"


# ==============================================================================
# 2. TEST GET /api/v1/pregnancy-profiles/active (Lấy hồ sơ đang hoạt động)
# ==============================================================================

def test_get_active_profile(db_session, sample_users):
    patient = sample_users["patient1"]
    doctor = sample_users["doctor"]
    lmp_date = date.today() - timedelta(days=70)

    # Tạo hồ sơ active
    payload = CreatePregnancyProfileRequest(
        calculation_method="lmp",
        lmp=lmp_date,
        primary_doctor_id=doctor.id
    )
    created = create_pregnancy_profile(payload=payload, request=None, db=db_session, current_user=patient)

    # 1. Thai phụ tự lấy hồ sơ của mình
    res_patient = get_active_pregnancy_profile(
        patient_id=None,
        request=None,
        db=db_session,
        current_user=patient
    )
    assert res_patient.success is True
    assert res_patient.data.id == created.data.id
    assert res_patient.data.patient.id == patient.id
    assert res_patient.data.primary_doctor.id == doctor.id

    # 2. Bác sĩ tra cứu theo patient_id
    res_doctor = get_active_pregnancy_profile(
        patient_id=patient.id,
        request=None,
        db=db_session,
        current_user=doctor
    )
    assert res_doctor.success is True
    assert res_doctor.data.id == created.data.id


def test_get_active_profile_not_found(db_session, sample_users):
    patient = sample_users["patient1"]
    with pytest.raises(HTTPException) as exc_info:
        get_active_pregnancy_profile(
            patient_id=None,
            request=None,
            db=db_session,
            current_user=patient
        )
    assert exc_info.value.status_code == 404
    assert exc_info.value.detail["code"] == "ACTIVE_PROFILE_NOT_FOUND"


# ==============================================================================
# 3. TEST GET /api/v1/pregnancy-profiles/{profile_id} (Chi tiết theo ID & IDOR)
# ==============================================================================

def test_get_profile_detail_and_idor_protection(db_session, sample_users):
    patient1 = sample_users["patient1"]
    patient2 = sample_users["patient2"]
    doctor = sample_users["doctor"]

    lmp_date = date.today() - timedelta(days=70)
    created = create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(
            calculation_method="lmp", lmp=lmp_date, primary_doctor_id=doctor.id,
        ),
        request=None,
        db=db_session,
        current_user=patient1
    )
    profile_id = created.data.id

    # 1. Chính chủ xem hồ sơ -> 200 OK
    detail = get_pregnancy_profile_detail(
        profile_id=profile_id,
        target_date=None,
        request=None,
        db=db_session,
        current_user=patient1
    )
    assert detail.success is True
    assert detail.data.id == profile_id

    # 2. Bác sĩ xem hồ sơ -> 200 OK
    doc_view = get_pregnancy_profile_detail(
        profile_id=profile_id,
        target_date=None,
        request=None,
        db=db_session,
        current_user=doctor
    )
    assert doc_view.success is True

    # 3. Thai phụ khác cố xem hồ sơ (IDOR attack) -> 403 Forbidden
    with pytest.raises(HTTPException) as exc_info:
        get_pregnancy_profile_detail(
            profile_id=profile_id,
            target_date=None,
            request=None,
            db=db_session,
            current_user=patient2
        )
    assert exc_info.value.status_code == 403
    assert exc_info.value.detail["code"] == "PERMISSION_DENIED"

    with pytest.raises(HTTPException) as doctor_denied:
        get_pregnancy_profile_detail(profile_id, None, None, db_session, sample_users["other_doctor"])
    assert doctor_denied.value.status_code == 403


# ==============================================================================
# 4. TEST GET /api/v1/pregnancy-profiles (Danh sách phân trang & bộ lọc)
# ==============================================================================

def test_list_pregnancy_profiles(db_session, sample_users):
    doctor = sample_users["doctor"]
    patient1 = sample_users["patient1"]
    patient2 = sample_users["patient2"]

    # Tạo 2 hồ sơ
    create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(
            calculation_method="lmp", lmp=date.today() - timedelta(days=40), primary_doctor_id=doctor.id,
        ),
        request=None,
        db=db_session,
        current_user=patient1
    )
    create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(
            calculation_method="lmp", lmp=date.today() - timedelta(days=50),
            primary_doctor_id=sample_users["other_doctor"].id,
        ),
        request=None,
        db=db_session,
        current_user=patient2
    )

    list_res = list_pregnancy_profiles(
        page=1,
        page_size=10,
        status="active",
        search=None,
        doctor_id=None,
        db=db_session,
        current_user=doctor
    )

    assert list_res.success is True
    assert len(list_res.data.items) == 1
    assert list_res.data.items[0].patient_name == "Nguyen Thi A"
    assert list_res.data.pagination.total_items == 1
    other_doctor_id = sample_users["other_doctor"].id
    filtered = list_pregnancy_profiles(1, 10, "active", None, other_doctor_id, db_session, doctor)
    assert filtered.data.pagination.total_items == 0
    directory = list_pregnancy_profiles(1, 10, "active", None, None, db_session, sample_users["admin"])
    assert directory.data.pagination.total_items == 2


# ==============================================================================
# 5. TEST PUT /api/v1/pregnancy-profiles/{profile_id} (Cập nhật hồ sơ)
# ==============================================================================

def test_update_pregnancy_profile(db_session, sample_users):
    patient1 = sample_users["patient1"]
    lmp_original = date.today() - timedelta(days=60)

    created = create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(calculation_method="lmp", lmp=lmp_original),
        request=None,
        db=db_session,
        current_user=patient1
    )
    profile_id = created.data.id

    # Cập nhật ngày LMP mới và recalculate EDD
    new_lmp = date.today() - timedelta(days=70)
    update_payload = UpdatePregnancyProfileRequest(
        lmp=new_lmp,
        recalculate_edd=True
    )

    updated = update_pregnancy_profile(
        profile_id=profile_id,
        payload=update_payload,
        request=None,
        db=db_session,
        current_user=patient1
    )

    assert updated.success is True
    assert updated.data.lmp == new_lmp
    assert updated.data.edd == new_lmp + timedelta(days=280)
    assert updated.data.current_gestational_age.days == 70


def test_update_only_primary_doctor_with_historical_edd(db_session, sample_users):
    doctor = sample_users["doctor"]
    previous_edd = date.today() - timedelta(days=18)
    profile = PregnancyProfile(
        patient_id=sample_users["patient1"].id, primary_doctor_id=doctor.id, edd=previous_edd,
    )
    db_session.add(profile)
    db_session.commit()

    with pytest.raises(ValidationError, match="Ngày dự sinh"):
        UpdatePregnancyProfileRequest(primary_doctor_id=doctor.id, override_edd=previous_edd)

    result = update_pregnancy_profile(
        profile_id=profile.id,
        payload=UpdatePregnancyProfileRequest(primary_doctor_id=doctor.id),
        request=None,
        db=db_session,
        current_user=doctor,
    )
    assert result.data.primary_doctor_id == doctor.id
    assert result.data.edd == previous_edd

    listed = list_pregnancy_profiles(
        page=1, page_size=10, status=None, search=None, doctor_id=None,
        db=db_session, current_user=doctor,
    )
    assert listed.data.items[0].primary_doctor_id == doctor.id


# ==============================================================================
# 6. TEST PATCH /api/v1/pregnancy-profiles/{profile_id}/status (Đổi trạng thái)
# ==============================================================================

def test_update_pregnancy_profile_status(db_session, sample_users):
    patient1 = sample_users["patient1"]
    created = create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(calculation_method="lmp", lmp=date.today() - timedelta(days=60)),
        request=None,
        db=db_session,
        current_user=patient1
    )
    profile_id = created.data.id

    # Chuyển sang completed
    patch_payload = UpdatePregnancyProfileStatusRequest(
        status="completed",
        reason="Sinh thường an toàn tại Bệnh viện Phụ sản"
    )
    res = update_pregnancy_profile_status(
        profile_id=profile_id,
        payload=patch_payload,
        request=None,
        db=db_session,
        current_user=patient1
    )

    assert res.success is True
    assert res.data.status == "completed"

    # Bây giờ có thể tạo hồ sơ mới vì hồ sơ cũ đã completed
    new_profile = create_pregnancy_profile(
        payload=CreatePregnancyProfileRequest(calculation_method="lmp", lmp=date.today() - timedelta(days=20)),
        request=None,
        db=db_session,
        current_user=patient1
    )
    assert new_profile.success is True
    assert new_profile.data.status == "active"


# ==============================================================================
# 7. TEST POST /api/v1/pregnancy-profiles/calculate (Preview Utility Engine)
# ==============================================================================

def test_calculate_preview_endpoint():
    target = date(2026, 10, 18)
    lmp = date(2026, 6, 1)

    payload = CalculateGestationalAgeRequest(
        target_date=target,
        lmp=lmp
    )
    res = calculate_preview(payload)

    assert res["success"] is True
    assert res["data"]["calculated_edd"] == date(2027, 3, 8)
    assert res["data"]["gestational_age"]["days"] == 139
    assert res["data"]["gestational_age"]["formatted"] == "19w6d"


# ==============================================================================
# 8. TEST GET /api/v1/pregnancy-profiles/eligible-patients
# ==============================================================================

def test_get_eligible_patients(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doctor.eligible@example.com",
        password_hash="hash_doc",
        full_name="BS. Dang Thi Hoa",
        role="doctor"
    )
    # Thai phụ 1: có hồ sơ active
    patient1 = User(
        id=uuid.uuid4(),
        email="patient1.has_active@example.com",
        password_hash="hash_p1",
        full_name="Tran Thi Active",
        role="pregnant_woman",
        phone_number="0911111111"
    )
    # Thai phụ 2: chưa từng có hồ sơ nào
    patient2 = User(
        id=uuid.uuid4(),
        email="patient2.no_profile@example.com",
        password_hash="hash_p2",
        full_name="Le Thi ChuaHoSo",
        role="pregnant_woman",
        phone_number="0922222222"
    )
    # Thai phụ 3: có hồ sơ nhưng đã completed (đã sinh)
    patient3 = User(
        id=uuid.uuid4(),
        email="patient3.completed@example.com",
        password_hash="hash_p3",
        full_name="Pham Thi DaSinh",
        role="pregnant_woman",
        phone_number="0933333333"
    )
    db_session.add_all([doctor, patient1, patient2, patient3])
    db_session.commit()

    # Tạo hồ sơ active cho patient1
    profile1 = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient1.id,
        primary_doctor_id=doctor.id,
        lmp=date.today() - timedelta(days=60),
        edd=date.today() + timedelta(days=220),
        status="active",
        is_deleted=False
    )
    # Tạo hồ sơ completed cho patient3
    profile3 = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient3.id,
        primary_doctor_id=doctor.id,
        lmp=date.today() - timedelta(days=300),
        edd=date.today() - timedelta(days=20),
        status="completed",
        is_deleted=False
    )
    db_session.add_all([profile1, profile3])
    db_session.commit()

    # Bác sĩ gọi API lấy danh sách thai phụ đủ điều kiện tạo hồ sơ mới
    res = get_eligible_patients(db=db_session, current_user=doctor)

    assert res.success is True
    assert res.total == 1
    assert {p.id for p in res.data} == {patient3.id}


# ==============================================================================
# 8. TEST LOOKUP & CLAIM UNASSIGNED PREGNANCY PROFILE (HƯỚNG 1)
# ==============================================================================

def test_lookup_unassigned_profile_by_phone_and_email_normalized(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.lookup@example.com",
        password_hash="hash_doc",
        full_name="BS. Lookup",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="lan.nguyen@example.com",
        password_hash="hash_pat",
        full_name="Nguyen Thi Lan",
        role="pregnant_woman",
        phone_number="0909123456",
        is_active=True,
    )
    db_session.add_all([doctor, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=None,
        lmp=date.today() - timedelta(days=90),
        edd=date.today() + timedelta(days=190),
        status="active",
        is_deleted=False,
    )
    db_session.add(profile)
    db_session.commit()

    res_phone = lookup_unassigned_pregnancy_profile(
        contact="  0909123456  ",
        db=db_session,
        current_user=doctor,
    )
    assert res_phone.success is True
    assert res_phone.data.profile_id == profile.id
    assert res_phone.data.patient.full_name == "Nguyen Thi Lan"

    res_email = lookup_unassigned_pregnancy_profile(
        contact="  LAN.NGUYEN@EXAMPLE.COM ",
        db=db_session,
        current_user=doctor,
    )
    assert res_email.success is True
    assert res_email.data.profile_id == profile.id


def test_lookup_unassigned_profile_hides_other_doctor_profile(db_session):
    doctor1 = User(
        id=uuid.uuid4(),
        email="doc1.hide@example.com",
        password_hash="hash_d1",
        full_name="BS. Mot",
        role="doctor",
        is_active=True,
    )
    doctor2 = User(
        id=uuid.uuid4(),
        email="doc2.hide@example.com",
        password_hash="hash_d2",
        full_name="BS. Hai",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="assigned.other@example.com",
        password_hash="hash_p",
        full_name="Tran Thi RiengTu",
        role="pregnant_woman",
        phone_number="0988777666",
        is_active=True,
    )
    db_session.add_all([doctor1, doctor2, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor2.id,
        lmp=date.today() - timedelta(days=90),
        edd=date.today() + timedelta(days=190),
        status="active",
        is_deleted=False,
    )
    db_session.add(profile)
    db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        lookup_unassigned_pregnancy_profile(
            contact="0988777666",
            db=db_session,
            current_user=doctor1,
        )
    assert exc_info.value.status_code == 404


def test_lookup_unassigned_profile_reports_already_assigned_to_self(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.self@example.com",
        password_hash="hash_d",
        full_name="BS. TuNhan",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="self.assigned@example.com",
        password_hash="hash_p",
        full_name="Le Thi CuaToi",
        role="pregnant_woman",
        phone_number="0977111222",
        is_active=True,
    )
    db_session.add_all([doctor, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor.id,
        lmp=date.today() - timedelta(days=90),
        edd=date.today() + timedelta(days=190),
        status="active",
        is_deleted=False,
    )
    db_session.add(profile)
    db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        lookup_unassigned_pregnancy_profile(
            contact="0977111222",
            db=db_session,
            current_user=doctor,
        )
    assert exc_info.value.status_code == 409


def test_lookup_unassigned_profile_ignores_inactive_user_and_deleted_profile(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.inactive@example.com",
        password_hash="hash_d",
        full_name="BS. Filter",
        role="doctor",
        is_active=True,
    )
    inactive_patient = User(
        id=uuid.uuid4(),
        email="inactive.pat@example.com",
        password_hash="hash_p1",
        full_name="Thai Phu Khoa",
        role="pregnant_woman",
        phone_number="0911000111",
        is_active=False,
    )
    deleted_profile_patient = User(
        id=uuid.uuid4(),
        email="deleted.prof@example.com",
        password_hash="hash_p2",
        full_name="Thai Phu XoaHoSo",
        role="pregnant_woman",
        phone_number="0911000222",
        is_active=True,
    )
    completed_profile_patient = User(
        id=uuid.uuid4(),
        email="completed.prof@example.com",
        password_hash="hash_p3",
        full_name="Thai Phu DaSinh",
        role="pregnant_woman",
        phone_number="0911000333",
        is_active=True,
    )
    db_session.add_all([doctor, inactive_patient, deleted_profile_patient, completed_profile_patient])
    db_session.commit()

    db_session.add_all([
        PregnancyProfile(
            id=uuid.uuid4(),
            patient_id=inactive_patient.id,
            primary_doctor_id=None,
            lmp=date.today() - timedelta(days=90),
            edd=date.today() + timedelta(days=190),
            status="active",
            is_deleted=False,
        ),
        PregnancyProfile(
            id=uuid.uuid4(),
            patient_id=deleted_profile_patient.id,
            primary_doctor_id=None,
            lmp=date.today() - timedelta(days=90),
            edd=date.today() + timedelta(days=190),
            status="active",
            is_deleted=True,
        ),
        PregnancyProfile(
            id=uuid.uuid4(),
            patient_id=completed_profile_patient.id,
            primary_doctor_id=None,
            lmp=date.today() - timedelta(days=300),
            edd=date.today() - timedelta(days=20),
            status="completed",
            is_deleted=False,
        ),
    ])
    db_session.commit()

    for contact in ["0911000111", "0911000222", "0911000333"]:
        with pytest.raises(HTTPException) as exc_info:
            lookup_unassigned_pregnancy_profile(
                contact=contact,
                db=db_session,
                current_user=doctor,
            )
        assert exc_info.value.status_code == 404


def test_claim_pregnancy_profile_success_and_conflict(db_session):
    doctor1 = User(
        id=uuid.uuid4(),
        email="doc1.claim@example.com",
        password_hash="hash_d1",
        full_name="BS. NhanHoSo",
        role="doctor",
        is_active=True,
    )
    doctor2 = User(
        id=uuid.uuid4(),
        email="doc2.claim@example.com",
        password_hash="hash_d2",
        full_name="BS. NhanSau",
        role="doctor",
        is_active=True,
    )
    patient = User(
        id=uuid.uuid4(),
        email="claim.pat@example.com",
        password_hash="hash_p",
        full_name="Pham Thi Moi",
        role="pregnant_woman",
        phone_number="0966555444",
        is_active=True,
    )
    db_session.add_all([doctor1, doctor2, patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=None,
        lmp=date.today() - timedelta(days=100),
        edd=date.today() + timedelta(days=180),
        status="active",
        is_deleted=False,
    )
    db_session.add(profile)
    db_session.commit()

    res = claim_pregnancy_profile(
        profile_id=profile.id,
        request=None,
        db=db_session,
        current_user=doctor1,
    )
    assert res.success is True
    assert res.data.primary_doctor is not None
    assert res.data.primary_doctor.id == doctor1.id

    db_session.refresh(profile)
    assert profile.primary_doctor_id == doctor1.id

    audit = db_session.query(AuditLog).filter(
        AuditLog.target_id == profile.id,
        AuditLog.action == "CLAIM_PROFILE",
    ).first()
    assert audit is not None

    with pytest.raises(HTTPException) as exc_info:
        claim_pregnancy_profile(
            profile_id=profile.id,
            request=None,
            db=db_session,
            current_user=doctor2,
        )
    assert exc_info.value.status_code == 409


def test_claim_pregnancy_profile_rejects_inactive_patient(db_session):
    doctor = User(
        id=uuid.uuid4(),
        email="doc.claim.inactive@example.com",
        password_hash="hash_d",
        full_name="BS. CheckActive",
        role="doctor",
        is_active=True,
    )
    inactive_patient = User(
        id=uuid.uuid4(),
        email="inactive.claim@example.com",
        password_hash="hash_p",
        full_name="Thai Phu Khoa",
        role="pregnant_woman",
        phone_number="0955444333",
        is_active=False,
    )
    db_session.add_all([doctor, inactive_patient])
    db_session.commit()

    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=inactive_patient.id,
        primary_doctor_id=None,
        lmp=date.today() - timedelta(days=90),
        edd=date.today() + timedelta(days=190),
        status="active",
        is_deleted=False,
    )
    db_session.add(profile)
    db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        claim_pregnancy_profile(
            profile_id=profile.id,
            request=None,
            db=db_session,
            current_user=doctor,
        )
    assert exc_info.value.status_code == 404


def test_unassigned_lookup_and_claim_http_routing_and_rbac():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy.pool import StaticPool
    from app.api.deps import get_current_user, get_db
    from app.api.pregnancy import router as pregnancy_router

    http_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    HttpSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=http_engine)
    Base.metadata.create_all(bind=http_engine)
    db = HttpSessionLocal()

    try:
        doctor = User(
            id=uuid.uuid4(),
            email="http.doc@example.com",
            password_hash="x",
            full_name="BS. HTTP",
            role="doctor",
            is_active=True,
        )
        patient = User(
            id=uuid.uuid4(),
            email="http.pat@example.com",
            password_hash="x",
            full_name="Thai Phu HTTP",
            role="pregnant_woman",
            phone_number="0933444555",
            is_active=True,
        )
        admin = User(
            id=uuid.uuid4(),
            email="http.admin@example.com",
            password_hash="x",
            full_name="Admin HTTP",
            role="admin",
            is_active=True,
        )
        db.add_all([doctor, patient, admin])
        db.commit()

        profile = PregnancyProfile(
            id=uuid.uuid4(),
            patient_id=patient.id,
            primary_doctor_id=None,
            lmp=date.today() - timedelta(days=90),
            edd=date.today() + timedelta(days=190),
            status="active",
            is_deleted=False,
        )
        db.add(profile)
        db.commit()

        test_app = FastAPI()
        test_app.include_router(pregnancy_router, prefix="/api/v1/pregnancy-profiles")
        active_user = {"user": doctor}
        test_app.dependency_overrides[get_db] = lambda: db
        test_app.dependency_overrides[get_current_user] = lambda: active_user["user"]

        client = TestClient(test_app)

        # Route ordering check: /unassigned/lookup must NOT be captured by /{profile_id} (422)
        res_doc = client.get("/api/v1/pregnancy-profiles/unassigned/lookup", params={"contact": "0933444555"})
        assert res_doc.status_code == 200
        assert res_doc.json()["data"]["profile_id"] == str(profile.id)

        # RBAC check: pregnant_woman & admin get 403 on lookup and claim
        for non_doc in (patient, admin):
            active_user["user"] = non_doc
            r1 = client.get("/api/v1/pregnancy-profiles/unassigned/lookup", params={"contact": "0933444555"})
            r2 = client.post(f"/api/v1/pregnancy-profiles/{profile.id}/claim")
            assert r1.status_code == 403
            assert r2.status_code == 403
    finally:
        db.close()
        http_engine.dispose()
