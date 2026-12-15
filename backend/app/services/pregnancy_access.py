from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import RecordAccessError
from app.models.biometric_data import BiometricData
from app.models.pregnancy_profile import PregnancyProfile
from app.models.user import User


def can_access_profile(profile: PregnancyProfile, user: User) -> bool:
    if user.role == "doctor":
        return profile.primary_doctor_id == user.id
    if user.role == "pregnant_woman":
        return profile.patient_id == user.id
    return user.role == "admin"


def require_profile_access(profile: PregnancyProfile | None, user: User) -> PregnancyProfile:
    if profile is None or profile.is_deleted:
        raise RecordAccessError(404, "Không tìm thấy hồ sơ thai kỳ.")
    if not can_access_profile(profile, user):
        raise RecordAccessError(403, "Bạn không có quyền truy cập hồ sơ thai kỳ này.")
    return profile


def get_accessible_profile(db: Session, profile_id: UUID, user: User) -> PregnancyProfile:
    return require_profile_access(db.get(PregnancyProfile, profile_id), user)


def assigned_patient_ids(doctor_id: UUID):
    return select(PregnancyProfile.patient_id).where(
        PregnancyProfile.primary_doctor_id == doctor_id,
        PregnancyProfile.is_deleted.is_(False),
    )


def require_biometric_access(db: Session, biometric_id: UUID, user: User) -> None:
    biometric = db.get(BiometricData, biometric_id)
    if biometric is None or biometric.is_deleted:
        raise RecordAccessError(404, "Không tìm thấy dữ liệu sinh trắc.")
    require_profile_access(biometric.pregnancy_profile, user)
