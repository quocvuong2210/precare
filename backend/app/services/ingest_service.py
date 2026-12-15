from uuid import UUID

from sqlalchemy.orm import Session

from app.core.exceptions import RecordAccessError
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User
from app.services.pregnancy_access import get_accessible_profile, require_profile_access


def get_worklist_files(
    db: Session, user: User, status_filter: str | None, document_type: str | None,
    page: int, page_size: int,
) -> tuple[list[UploadedFile], int]:
    query = db.query(UploadedFile).join(UploadedFile.pregnancy_profile).filter(
        PregnancyProfile.is_deleted.is_(False),
    )
    if user.role == "doctor":
        query = query.filter(PregnancyProfile.primary_doctor_id == user.id)
    if status_filter:
        query = query.filter(UploadedFile.status == status_filter)
    if document_type:
        query = query.filter(UploadedFile.document_type == document_type)
    total_items = query.count()
    files = query.order_by(UploadedFile.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return files, total_items


def get_ingest_profile(db: Session, profile_id: UUID, user: User) -> PregnancyProfile:
    return get_accessible_profile(db, profile_id, user)


def get_ingest_file(
    db: Session, file_id: UUID, user: User, *, for_update: bool = False
) -> UploadedFile:
    uploaded_file = db.get(UploadedFile, file_id, with_for_update=for_update)
    if uploaded_file is None:
        raise RecordAccessError(404, "Không tìm thấy tài liệu.")
    require_profile_access(uploaded_file.pregnancy_profile, user)
    return uploaded_file


def get_task_file(db: Session, task_id: str, user: User) -> UploadedFile:
    uploaded_file = db.query(UploadedFile).filter(UploadedFile.celery_task_id == task_id).first()
    if uploaded_file is None:
        raise RecordAccessError(404, "Không tìm thấy tác vụ OCR.")
    require_profile_access(uploaded_file.pregnancy_profile, user)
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
        require_profile_access(uploaded_file.pregnancy_profile, user)
    return files
