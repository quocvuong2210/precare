import io
import logging
import os
import uuid
from datetime import date, datetime
from typing import List, Optional, Tuple
from uuid import UUID

from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session, aliased, joinedload

from app.core.audit import log_audit_event
from app.models.consultation import ConsultationMessage, ConsultationThread
from app.models.pregnancy_profile import PregnancyProfile
from app.models.user import User
from app.schemas.consultation import (
    AttachmentUploadResponse,
    BiometricSnapshot,
    ConsultationMessageCreate,
    ConsultationMessageResponse,
    ConsultationPriority,
    ConsultationPriorityTopic,
    ConsultationThreadResponse,
)
from app.services.notification_service import create_notification, notify_doctors
from app.services.storage_service import storage_service

logger = logging.getLogger(__name__)

ALLOWED_IMAGE_CONTENT_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/heic": ".heic",
}
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024  # 10 MB
PRIORITY_BY_TOPIC: dict[ConsultationPriorityTopic, ConsultationPriority] = {
    "abdominal_pain": 1,
    "bleeding_or_fluid": 2,
    "swelling_or_blood_pressure": 1,
    "reduced_fetal_movement": 2,
}


class ConsultationError(Exception):
    """Base domain error for consultation operations."""

    status_code: int = 400

    def __init__(self, detail: str, status_code: Optional[int] = None):
        super().__init__(detail)
        self.detail = detail
        if status_code is not None:
            self.status_code = status_code


class ConsultationNotFoundError(ConsultationError):
    status_code = 404


class ConsultationForbiddenError(ConsultationError):
    status_code = 403


class ConsultationConflictError(ConsultationError):
    status_code = 409


class ConsultationThreadNotClaimedError(ConsultationConflictError):
    status_code = 409


class ConsultationValidationError(ConsultationError):
    status_code = 400


def _to_sender_role(user: User) -> str:
    if user.role == "pregnant_woman":
        return "patient"
    if user.role == "doctor":
        return "doctor"
    raise ConsultationForbiddenError("Role không được phép truy cập tư vấn.")


def get_user_by_id(db: Session, user_id: UUID) -> Optional[User]:
    """Fetch a user by UUID."""
    return db.query(User).filter(User.id == user_id).first()


def _get_thread_or_404(db: Session, thread_id: UUID, *, lock: bool = False) -> ConsultationThread:
    query = db.query(ConsultationThread).filter(ConsultationThread.id == thread_id)
    if lock:
        query = query.populate_existing().with_for_update()
    thread = query.first()
    if not thread:
        raise ConsultationNotFoundError("Không tìm thấy luồng tư vấn.")
    return thread


def authorize_typing_targets(db: Session, thread_id: UUID, user: User) -> List[str]:
    """Verify user is a participant in the thread and return target user IDs for typing events."""
    thread = _get_thread_or_404(db, thread_id)
    if user.role == "pregnant_woman" and thread.patient_id == user.id:
        return [str(thread.assigned_doctor_id)] if thread.assigned_doctor_id is not None and thread.status == "active" else []
    if user.role == "doctor" and thread.assigned_doctor_id == user.id:
        return [str(thread.patient_id)] if thread.status == "active" else []
    raise ConsultationForbiddenError("Bạn không có quyền trong luồng này.")


def get_or_create_patient_thread(
    db: Session,
    patient_id: UUID,
    subject: Optional[str] = None,
) -> Tuple[ConsultationThread, bool]:
    """Return (thread, created) for patient's open thread ('waiting'|'active'), creating if needed."""
    existing = (
        db.query(ConsultationThread)
        .filter(
            ConsultationThread.patient_id == patient_id,
            ConsultationThread.status.in_(["waiting", "active"]),
        )
        .first()
    )
    if existing:
        return existing, False

    profile = (
        db.query(PregnancyProfile)
        .filter(
            PregnancyProfile.patient_id == patient_id,
            PregnancyProfile.status == "active",
            PregnancyProfile.is_deleted.is_(False),
        )
        .first()
    )

    assigned_doctor_id = profile.primary_doctor_id if profile else None
    initial_status = "active" if assigned_doctor_id is not None else "waiting"
    now = datetime.utcnow()

    thread = ConsultationThread(
        patient_id=patient_id,
        pregnancy_profile_id=profile.id if profile else None,
        assigned_doctor_id=assigned_doctor_id,
        status=initial_status,
        subject=subject,
        last_message_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(thread)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing_after_race = (
            db.query(ConsultationThread)
            .filter(
                ConsultationThread.patient_id == patient_id,
                ConsultationThread.status.in_(["waiting", "active"]),
            )
            .first()
        )
        if existing_after_race:
            return existing_after_race, False
        raise

    db.refresh(thread)
    logger.info(
        "Created consultation thread_id=%s patient_id=%s status=%s",
        thread.id,
        patient_id,
        thread.status,
    )
    return thread, True


def _available_queue_for_doctor(doctor_id: UUID):
    previous = aliased(ConsultationThread)
    return and_(
        ConsultationThread.status == "waiting",
        ConsultationThread.assigned_doctor_id.is_(None),
        ~exists().where(
            previous.id == ConsultationThread.previous_thread_id,
            previous.assigned_doctor_id == doctor_id,
        ),
    )


def list_threads_for_user(
    db: Session,
    user: User,
    scope: str = "mine",
    limit: int = 30,
    offset: int = 0,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
) -> Tuple[List[ConsultationThread], int]:
    """List consultation threads visible to the current patient or doctor."""
    query = db.query(ConsultationThread)

    if user.role == "pregnant_woman":
        query = query.filter(ConsultationThread.patient_id == user.id)
    elif user.role == "doctor":
        if scope == "mine":
            query = query.filter(ConsultationThread.assigned_doctor_id == user.id)
        elif scope == "queue":
            query = query.filter(_available_queue_for_doctor(user.id))
        elif scope == "all":
            query = query.filter(
                or_(
                    ConsultationThread.assigned_doctor_id == user.id,
                    _available_queue_for_doctor(user.id),
                )
            )
        else:
            raise ConsultationValidationError("Tham số scope không hợp lệ.")
    else:
        raise ConsultationForbiddenError("Role không được phép truy cập tư vấn.")

    if status_filter is not None:
        if status_filter not in ("waiting", "active", "closed"):
            raise ConsultationValidationError("Trạng thái luồng tư vấn không hợp lệ.")
        query = query.filter(ConsultationThread.status == status_filter)

    if search and user.role == "doctor":
        search_term = f"%{search.strip()}%"
        query = query.join(User, ConsultationThread.patient_id == User.id).filter(
            ConsultationThread.assigned_doctor_id == user.id,
            User.full_name.ilike(search_term)
        )

    total = query.count()
    items = (
        query.options(
            joinedload(ConsultationThread.patient),
            joinedload(ConsultationThread.assigned_doctor),
            joinedload(ConsultationThread.pregnancy_profile),
        )
        .order_by(ConsultationThread.last_message_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return items, total


def get_thread_list_counts(db: Session, user: User) -> Tuple[int, int]:
    """Return (queue_count, unread_total) for the current user."""
    if user.role == "pregnant_woman":
        unread_sum = (
            db.query(func.coalesce(func.sum(ConsultationThread.patient_unread_count), 0))
            .filter(ConsultationThread.patient_id == user.id, ConsultationThread.status != "closed")
            .scalar()
        )
        return 0, int(unread_sum or 0)

    if user.role == "doctor":
        queue_count = (
            db.query(ConsultationThread)
            .filter(_available_queue_for_doctor(user.id))
            .count()
        )
        unread_sum = (
            db.query(func.coalesce(func.sum(ConsultationThread.doctor_unread_count), 0))
            .filter(ConsultationThread.assigned_doctor_id == user.id, ConsultationThread.status == "active")
            .scalar()
        )
        return int(queue_count), int(unread_sum or 0)

    return 0, 0


def claim_thread(db: Session, thread_id: UUID, doctor: User) -> ConsultationThread:
    """Atomically claim a waiting thread from the shared queue for a doctor."""
    if doctor.role != "doctor":
        raise ConsultationForbiddenError("Chỉ bác sĩ mới có thể nhận ca tư vấn.")

    _get_thread_or_404(db, thread_id)

    now = datetime.utcnow()
    updated_rows = (
        db.query(ConsultationThread)
        .filter(
            ConsultationThread.id == thread_id,
            _available_queue_for_doctor(doctor.id),
        )
        .update(
            {
                ConsultationThread.assigned_doctor_id: doctor.id,
                ConsultationThread.status: "active",
                ConsultationThread.updated_at: now,
            },
            synchronize_session=False,
        )
    )
    if updated_rows == 0:
        db.rollback()
        raise ConsultationConflictError(
            "Luồng tư vấn đã được bác sĩ khác nhận hoặc đã đóng."
        )

    log_audit_event(db, doctor.id, "consultation_claimed", "consultation_threads", thread_id, commit=False)
    db.commit()
    db.expire_all()
    thread = _get_thread_or_404(db, thread_id)
    logger.info("Claimed thread_id=%s by doctor_id=%s", thread_id, doctor.id)
    return thread


def handoff_thread(
    db: Session, thread_id: UUID, user: User, *, patient_requested: bool
) -> Tuple[ConsultationThread, ConsultationThread, bool]:
    """Archive the current conversation and queue a separate consultation."""
    thread = _get_thread_or_404(db, thread_id, lock=True)
    if patient_requested:
        allowed = user.role == "pregnant_woman" and thread.patient_id == user.id
    else:
        allowed = user.role == "doctor" and thread.assigned_doctor_id == user.id
    if not allowed:
        raise ConsultationForbiddenError("Bạn không có quyền chuyển ca tư vấn này.")
    if thread.status != "active":
        successor = db.query(ConsultationThread).filter_by(previous_thread_id=thread.id).first()
        if successor is not None:
            return thread, successor, False
        raise ConsultationConflictError("Chỉ có thể chuyển ca đang được tư vấn.")

    now = datetime.utcnow()
    thread.status = "closed"
    thread.updated_at = now
    db.flush()
    successor = ConsultationThread(
        patient_id=thread.patient_id,
        pregnancy_profile_id=thread.pregnancy_profile_id,
        priority=thread.priority,
        status="waiting",
        previous_thread_id=thread.id,
    )
    db.add(successor)
    action = "consultation_doctor_change" if patient_requested else "consultation_released"
    log_audit_event(db, user.id, action, "consultation_threads", thread.id, commit=False)
    db.commit()
    db.refresh(successor)
    return thread, successor, True


def get_previous_doctor_id(db: Session, thread: ConsultationThread) -> Optional[UUID]:
    if thread.previous_thread_id is None:
        return None
    return db.query(ConsultationThread.assigned_doctor_id).filter_by(id=thread.previous_thread_id).scalar()


def close_thread(db: Session, thread_id: UUID, user: User) -> ConsultationThread:
    """Close a consultation thread (idempotent if already closed)."""
    thread = _get_thread_or_404(db, thread_id, lock=True)
    is_patient_owner = user.role == "pregnant_woman" and thread.patient_id == user.id
    is_assigned_doctor = user.role == "doctor" and thread.assigned_doctor_id == user.id
    if not (is_patient_owner or is_assigned_doctor):
        raise ConsultationForbiddenError("Bạn không có quyền đóng luồng tư vấn này.")

    if thread.status == "closed":
        return thread

    thread.status = "closed"
    thread.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(thread)
    logger.info("Closed thread_id=%s by user_id=%s", thread_id, user.id)
    return thread


def create_message(
    db: Session,
    thread_id: UUID,
    sender: User,
    payload: ConsultationMessageCreate,
) -> Tuple[ConsultationMessage, ConsultationThread]:
    """Create a consultation message, update unread counters, and emit notifications."""
    sender_role = _to_sender_role(sender)
    thread = _get_thread_or_404(db, thread_id, lock=True)

    if sender_role == "patient":
        if thread.patient_id != sender.id:
            raise ConsultationForbiddenError("Bạn không có quyền gửi tin vào luồng này.")
    else:
        if payload.priority_topic is not None:
            raise ConsultationValidationError("Chỉ thai phụ có thể gửi chủ đề ưu tiên.")
        if thread.status == "waiting":
            raise ConsultationThreadNotClaimedError(
                "Bác sĩ cần nhận ca tư vấn trước khi gửi tin nhắn."
            )
        if thread.assigned_doctor_id != sender.id:
            raise ConsultationForbiddenError("Bạn không có quyền gửi tin vào luồng này.")

    if thread.status == "closed":
        raise ConsultationConflictError("Luồng tư vấn đã đóng, không thể gửi tin nhắn.")

    if payload.attachment_object_key is not None:
        expected_prefix = f"consultations/{thread_id}/"
        if (
            payload.message_type != "image"
            or not payload.attachment_object_key.startswith(expected_prefix)
            or ".." in payload.attachment_object_key
        ):
            raise ConsultationValidationError(
                "attachment_object_key không hợp lệ hoặc không thuộc luồng tư vấn này."
            )

    now = datetime.utcnow()
    snapshot_dict = (
        payload.biometric_snapshot.model_dump(mode="json")
        if payload.biometric_snapshot is not None
        else None
    )

    msg = ConsultationMessage(
        thread_id=thread.id,
        sender_id=sender.id,
        sender_role=sender_role,
        message_type=payload.message_type,
        content=payload.content,
        attachment_object_key=payload.attachment_object_key,
        biometric_snapshot=snapshot_dict,
        is_read=False,
        created_at=now,
    )
    db.add(msg)

    thread.last_message_at = now
    thread.updated_at = now
    if payload.priority_topic is not None:
        priority = PRIORITY_BY_TOPIC[payload.priority_topic]
        thread.priority = case(
            (ConsultationThread.priority < priority, priority),
            else_=ConsultationThread.priority,
        )
    if sender_role == "patient":
        thread.doctor_unread_count = (thread.doctor_unread_count or 0) + 1
        if thread.assigned_doctor_id is not None:
            create_notification(
                db=db,
                user_id=thread.assigned_doctor_id,
                title="Tin nhắn tư vấn mới",
                content="Thai phụ vừa gửi một tin nhắn tư vấn mới.",
                notification_type="consultation_message",
                commit=False,
            )
        else:
            notify_doctors(
                db=db,
                title="Ca tư vấn mới đang chờ",
                content="Có tin nhắn tư vấn mới trong hàng đợi chung.",
                notification_type="consultation_message",
                exclude_user_id=get_previous_doctor_id(db, thread),
                commit=False,
            )
    else:
        thread.patient_unread_count = (thread.patient_unread_count or 0) + 1
        create_notification(
            db=db,
            user_id=thread.patient_id,
            title="Phản hồi từ bác sĩ",
            content="Bác sĩ đã phản hồi tin nhắn tư vấn của bạn.",
            notification_type="consultation_message",
            commit=False,
        )

    db.commit()
    db.refresh(msg)
    db.refresh(thread)
    logger.info(
        "Created message_id=%s thread_id=%s sender_role=%s",
        msg.id,
        thread.id,
        sender_role,
    )
    return msg, thread


def list_messages(
    db: Session,
    thread_id: UUID,
    user: User,
    limit: int = 50,
    offset: int = 0,
    before_id: Optional[UUID] = None,
) -> Tuple[List[ConsultationMessage], int, bool]:
    """List messages for the patient and the doctor assigned to this conversation."""
    thread = _get_thread_or_404(db, thread_id)

    if user.role == "pregnant_woman":
        if thread.patient_id != user.id:
            raise ConsultationForbiddenError("Bạn không có quyền xem luồng tư vấn này.")
    elif user.role == "doctor":
        if thread.assigned_doctor_id != user.id:
            raise ConsultationForbiddenError("Bạn không có quyền xem luồng tư vấn này.")
    else:
        raise ConsultationForbiddenError("Role không được phép truy cập tư vấn.")

    messages = db.query(ConsultationMessage).filter(ConsultationMessage.thread_id == thread_id)
    return _page_messages(messages, limit, offset, before_id)


def list_handoff_history(
    db: Session,
    thread_id: UUID,
    user: User,
    limit: int = 50,
    offset: int = 0,
) -> Tuple[List[ConsultationMessage], int, bool]:
    """Read archived segments in the active doctor's handoff chain."""
    thread = _get_thread_or_404(db, thread_id)
    if (
        user.role != "doctor"
        or thread.status != "active"
        or thread.assigned_doctor_id != user.id
    ):
        raise ConsultationForbiddenError("Chỉ bác sĩ đang phụ trách ca mới được xem lịch sử bàn giao.")
    if thread.previous_thread_id is None:
        return [], 0, False

    eligible = select(ConsultationThread.id, ConsultationThread.previous_thread_id).where(
        ConsultationThread.patient_id == thread.patient_id,
        ConsultationThread.pregnancy_profile_id == thread.pregnancy_profile_id,
        ConsultationThread.status == "closed",
    )
    history = eligible.where(ConsultationThread.id == thread.previous_thread_id).cte(
        "handoff_chain", recursive=True
    )
    history = history.union(
        eligible.join(history, ConsultationThread.id == history.c.previous_thread_id)
    )
    messages = db.query(ConsultationMessage).filter(
        ConsultationMessage.thread_id.in_(select(history.c.id))
    )
    return _page_messages(messages, limit, offset)


def _page_messages(
    base_query: Query,
    limit: int,
    offset: int,
    before_id: Optional[UUID] = None,
) -> Tuple[List[ConsultationMessage], int, bool]:
    total = base_query.count()

    filtered_query = base_query
    if before_id is not None:
        ref_msg = base_query.filter(ConsultationMessage.id == before_id).first()
        if ref_msg is None:
            return [], total, False
        filtered_query = filtered_query.filter(
            or_(
                ConsultationMessage.created_at < ref_msg.created_at,
                and_(
                    ConsultationMessage.created_at == ref_msg.created_at,
                    ConsultationMessage.id < ref_msg.id,
                ),
            )
        )
        rows = (
            filtered_query.order_by(
                ConsultationMessage.created_at.desc(),
                ConsultationMessage.id.desc(),
            )
            .limit(limit)
            .all()
        )
    else:
        rows = (
            filtered_query.order_by(
                ConsultationMessage.created_at.desc(),
                ConsultationMessage.id.desc(),
            )
            .offset(offset)
            .limit(limit)
            .all()
        )

    rows.reverse()
    if before_id is not None and rows:
        oldest = rows[0]
        has_more = (
            base_query.filter(
                or_(
                    ConsultationMessage.created_at < oldest.created_at,
                    and_(
                        ConsultationMessage.created_at == oldest.created_at,
                        ConsultationMessage.id < oldest.id,
                    ),
                )
            ).first()
            is not None
        )
    else:
        has_more = (offset + len(rows)) < total
    return rows, total, has_more


def mark_thread_read(
    db: Session, thread_id: UUID, user: User
) -> Tuple[int, ConsultationThread]:
    """Mark all unread messages from the opposite party as read and reset unread count."""
    thread = _get_thread_or_404(db, thread_id, lock=True)

    if user.role == "pregnant_woman" and thread.patient_id == user.id:
        opposite_role = "doctor"
    elif user.role == "doctor" and thread.assigned_doctor_id == user.id:
        opposite_role = "patient"
    else:
        raise ConsultationForbiddenError("Bạn không có quyền đánh dấu đã đọc luồng này.")
    if thread.status == "closed":
        return 0, thread
    if opposite_role == "doctor":
        thread.patient_unread_count = 0
    else:
        thread.doctor_unread_count = 0

    now = datetime.utcnow()
    marked_count = (
        db.query(ConsultationMessage)
        .filter(
            ConsultationMessage.thread_id == thread_id,
            ConsultationMessage.sender_role == opposite_role,
            ConsultationMessage.is_read.is_(False),
        )
        .update(
            {
                ConsultationMessage.is_read: True,
                ConsultationMessage.read_at: now,
            },
            synchronize_session=False,
        )
    )
    thread.updated_at = now
    db.commit()
    db.refresh(thread)
    return int(marked_count), thread


def upload_thread_attachment(
    db: Session,
    thread_id: UUID,
    user: User,
    file_bytes: bytes,
    original_filename: str,
    content_type: str,
) -> AttachmentUploadResponse:
    """Upload an image attachment for a consultation thread to MinIO and return pre-signed URL."""
    thread = _get_thread_or_404(db, thread_id)
    is_patient_owner = user.role == "pregnant_woman" and thread.patient_id == user.id
    is_assigned_doctor = user.role == "doctor" and thread.assigned_doctor_id == user.id
    if not (is_patient_owner or is_assigned_doctor):
        raise ConsultationForbiddenError("Bạn không có quyền tải tệp lên luồng tư vấn này.")
    if thread.status == "closed":
        raise ConsultationConflictError("Luồng tư vấn đã đóng, không thể tải tệp đính kèm.")

    normalized_ct = (content_type or "").lower().split(";")[0].strip()
    if normalized_ct not in ALLOWED_IMAGE_CONTENT_TYPES:
        raise ConsultationValidationError(
            "Chỉ hỗ trợ định dạng ảnh JPEG, PNG, WEBP hoặc HEIC.",
            status_code=400,
        )

    if len(file_bytes) > MAX_ATTACHMENT_BYTES:
        raise ConsultationValidationError(
            "Dung lượng ảnh vượt quá giới hạn tối đa 10 MB.",
            status_code=413,
        )

    ext = os.path.splitext(original_filename or "")[1].lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp", ".heic"}:
        ext = ALLOWED_IMAGE_CONTENT_TYPES[normalized_ct]

    object_key = f"consultations/{thread_id}/{uuid.uuid4()}{ext}"
    storage_service.client.put_object(
        bucket_name=storage_service.bucket_name,
        object_name=object_key,
        data=io.BytesIO(file_bytes),
        length=len(file_bytes),
        content_type=normalized_ct,
    )
    preview_url = storage_service.generate_presigned_view_url(object_key)
    return AttachmentUploadResponse(
        attachment_object_key=object_key,
        preview_url=preview_url,
    )


def build_message_response(
    msg: ConsultationMessage,
    sender_name: Optional[str] = None,
) -> ConsultationMessageResponse:
    """Serialize ConsultationMessage ORM model with short-lived pre-signed attachment URL."""
    attachment_url: Optional[str] = None
    if msg.attachment_object_key:
        try:
            attachment_url = storage_service.generate_presigned_view_url(
                msg.attachment_object_key
            )
        except Exception:
            logger.warning(
                "Failed to generate pre-signed URL for message_id=%s", msg.id
            )

    snapshot: Optional[BiometricSnapshot] = None
    if msg.biometric_snapshot is not None:
        snapshot = BiometricSnapshot.model_validate(msg.biometric_snapshot)

    resolved_name = sender_name
    if resolved_name is None and msg.sender is not None:
        resolved_name = msg.sender.full_name

    return ConsultationMessageResponse(
        id=msg.id,
        thread_id=msg.thread_id,
        sender_id=msg.sender_id,
        sender_role=msg.sender_role,
        sender_name=resolved_name,
        message_type=msg.message_type,
        content=msg.content,
        attachment_object_key=msg.attachment_object_key,
        attachment_url=attachment_url,
        biometric_snapshot=snapshot,
        is_read=msg.is_read,
        read_at=msg.read_at,
        created_at=msg.created_at,
    )


def _serialize_thread(
    thread: ConsultationThread,
    last_msg: Optional[ConsultationMessage],
) -> ConsultationThreadResponse:
    patient_name = thread.patient.full_name if thread.patient else None
    doctor_name = thread.assigned_doctor.full_name if thread.assigned_doctor else None

    current_ga_days: Optional[int] = None
    if thread.pregnancy_profile is not None and thread.pregnancy_profile.edd is not None:
        days_until = (thread.pregnancy_profile.edd - date.today()).days
        current_ga_days = max(0, min(315, 280 - days_until))

    last_preview: Optional[str] = None
    if last_msg is not None:
        if last_msg.content:
            last_preview = last_msg.content[:120]
        elif last_msg.message_type == "image":
            last_preview = "[Hình ảnh]"
        elif last_msg.message_type == "biometric_snapshot":
            last_preview = "[Chỉ số siêu âm]"

    return ConsultationThreadResponse(
        id=thread.id,
        patient_id=thread.patient_id,
        patient_name=patient_name,
        pregnancy_profile_id=thread.pregnancy_profile_id,
        current_ga_days=current_ga_days,
        assigned_doctor_id=thread.assigned_doctor_id,
        assigned_doctor_name=doctor_name,
        status=thread.status,
        priority=thread.priority,
        previous_thread_id=thread.previous_thread_id,
        subject=thread.subject,
        last_message_at=thread.last_message_at,
        last_message_preview=last_preview,
        patient_unread_count=thread.patient_unread_count,
        doctor_unread_count=thread.doctor_unread_count,
        created_at=thread.created_at,
        updated_at=thread.updated_at,
    )


def build_queue_thread_response(thread: ConsultationThread) -> ConsultationThreadResponse:
    return ConsultationThreadResponse(
        id=thread.id,
        status=thread.status,
        priority=thread.priority,
        last_message_at=thread.last_message_at,
        patient_unread_count=0,
        doctor_unread_count=0,
        created_at=thread.created_at,
        updated_at=thread.updated_at,
    )


def build_thread_responses(
    db: Session,
    threads: List[ConsultationThread],
    *,
    redact_waiting: bool = False,
) -> List[ConsultationThreadResponse]:
    """Batch-serialize consultation threads without N+1 last-message queries."""
    if not threads:
        return []

    redacted_ids = {t.id for t in threads if redact_waiting and t.status == "waiting"}
    thread_ids = [t.id for t in threads if t.id not in redacted_ids]
    if not thread_ids:
        return [build_queue_thread_response(t) for t in threads]
    ranked = (
        db.query(
            ConsultationMessage.id.label("msg_id"),
            func.row_number()
            .over(
                partition_by=ConsultationMessage.thread_id,
                order_by=(
                    ConsultationMessage.created_at.desc(),
                    ConsultationMessage.id.desc(),
                ),
            )
            .label("rn"),
        )
        .filter(ConsultationMessage.thread_id.in_(thread_ids))
        .subquery()
    )
    latest_messages = (
        db.query(ConsultationMessage)
        .join(ranked, ConsultationMessage.id == ranked.c.msg_id)
        .filter(ranked.c.rn == 1)
        .all()
    )
    last_msg_by_thread = {msg.thread_id: msg for msg in latest_messages}
    return [
        build_queue_thread_response(t) if t.id in redacted_ids else _serialize_thread(t, last_msg_by_thread.get(t.id))
        for t in threads
    ]


def build_thread_response(
    db: Session,
    thread: ConsultationThread,
    last_msg: Optional[ConsultationMessage] = None,
) -> ConsultationThreadResponse:
    """Serialize ConsultationThread ORM model with patient/doctor names, GA, and preview."""
    if last_msg is not None:
        return _serialize_thread(thread, last_msg)
    return build_thread_responses(db, [thread])[0]
