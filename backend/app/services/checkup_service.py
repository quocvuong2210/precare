from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.exceptions import RecordAccessError
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.pregnancy_profile import PregnancyProfile
from app.models.user import User
from app.schemas.checkup import CreateCheckupRequest


def get_checkup_profile(db: Session, profile_id: UUID, user: User) -> PregnancyProfile:
    profile = db.query(PregnancyProfile).filter(
        PregnancyProfile.id == profile_id,
        PregnancyProfile.is_deleted.is_(False),
    ).first()
    if profile is None:
        raise RecordAccessError(404, "Không tìm thấy hồ sơ thai kỳ hoặc hồ sơ đã bị xóa.")
    if user.role == "pregnant_woman" and profile.patient_id != user.id:
        raise RecordAccessError(403, "Bạn không có quyền thêm lần khám cho hồ sơ thai kỳ này.")
    return profile


def get_patient_checkup_doctor(db: Session, profile: PregnancyProfile) -> UUID:
    if profile.primary_doctor_id is not None:
        return profile.primary_doctor_id
    doctors = db.query(User).filter(User.role == "doctor")
    doctor = doctors.filter(User.is_active.is_(True)).first() or doctors.first()
    if doctor is None:
        raise RecordAccessError(400, "Hệ thống chưa có bác sĩ để tiếp nhận phiếu khám này.")
    return doctor.id


def evaluate_blood_pressure(systolic: int | None, diastolic: int | None) -> str:
    if systolic is None or diastolic is None:
        return "normal"
    if systolic >= 180 or diastolic >= 120:
        return "crisis"
    if systolic >= 140 or diastolic >= 90:
        return "stage1_hypertension"
    if 120 <= systolic <= 139 or 80 <= diastolic <= 89:
        return "elevated"
    return "normal"


def _gestational_age_days(edd: date, checkup_date: date) -> int:
    days = 280 - (edd - checkup_date).days
    if not 0 <= days <= 315:
        raise RecordAccessError(
            422, f"Tuổi thai tính toán ({days} ngày) nằm ngoài giới hạn sinh lý cho phép (0 - 315 ngày)."
        )
    return days


def stage_checkup(
    db: Session,
    profile: PregnancyProfile,
    payload: CreateCheckupRequest,
    doctor_id: UUID,
    *,
    verifier_id: UUID | None = None,
) -> Checkup:
    """Stage a new checkup in the caller's transaction."""
    ga_days = _gestational_age_days(profile.edd, payload.checkup_date)
    checkup = Checkup(
        pregnancy_profile_id=profile.id,
        doctor_id=doctor_id,
        checkup_date=payload.checkup_date,
        gestational_age_days=ga_days,
        weight_kg=Decimal(str(payload.weight_kg)) if payload.weight_kg is not None else None,
        blood_pressure_systolic=payload.blood_pressure_systolic,
        blood_pressure_diastolic=payload.blood_pressure_diastolic,
        notes=payload.notes,
    )
    db.add(checkup)

    if payload.biometrics is not None:
        values = payload.biometrics.model_dump(exclude_none=True)
        checkup.biometrics = BiometricData(
            pregnancy_profile_id=profile.id,
            gestational_age_days=ga_days,
            status="verified" if verifier_id is not None else "pending_verification",
            verified_by=verifier_id,
            **{field: Decimal(str(value)) for field, value in values.items()},
        )

    db.flush()
    return checkup
