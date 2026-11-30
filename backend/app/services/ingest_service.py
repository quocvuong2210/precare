from uuid import UUID

from sqlalchemy.orm import Session

from app.core.exceptions import RecordAccessError
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User


def _check_profile_access(profile: PregnancyProfile | None, user: User) -> None:
    if profile is None or profile.is_deleted:
        raise RecordAccessError(404, "Không tìm thấy hồ sơ thai kỳ.")
    if user.role == "pregnant_woman" and profile.patient_id != user.id:
        raise RecordAccessError(403, "Bạn không có quyền thao tác trên hồ sơ thai kỳ này.")


def get_ingest_profile(db: Session, profile_id: UUID, user: User) -> PregnancyProfile:
    profile = db.get(PregnancyProfile, profile_id)
    _check_profile_access(profile, user)
    return profile


def get_ingest_file(
    db: Session, file_id: UUID, user: User, *, for_update: bool = False
) -> UploadedFile:
    uploaded_file = db.get(UploadedFile, file_id, with_for_update=for_update)
    if uploaded_file is None:
        raise RecordAccessError(404, "Không tìm thấy tài liệu.")
    _check_profile_access(uploaded_file.pregnancy_profile, user)
    return uploaded_file


def get_task_file(db: Session, task_id: str, user: User) -> UploadedFile:
    uploaded_file = db.query(UploadedFile).filter(UploadedFile.celery_task_id == task_id).first()
    if uploaded_file is None:
        raise RecordAccessError(404, "Không tìm thấy tác vụ OCR.")
    _check_profile_access(uploaded_file.pregnancy_profile, user)
    return uploaded_file


def get_batch_files(db: Session, upload_ids: list[UUID], user: User) -> dict[UUID, UploadedFile]:
    if not upload_ids:
        return {}
    files = {
        uploaded_file.id: uploaded_file
        for uploaded_file in db.query(UploadedFile).filter(UploadedFile.id.in_(upload_ids)).all()
    }
    if not files:
        raise RecordAccessError(404, "Không tìm thấy tài liệu trong đợt tải lên.")
    for uploaded_file in files.values():
        _check_profile_access(uploaded_file.pregnancy_profile, user)
    return files
