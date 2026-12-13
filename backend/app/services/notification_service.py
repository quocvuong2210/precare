from datetime import datetime
import logging
from typing import List, Optional, Tuple
from uuid import UUID
from sqlalchemy.orm import Session

from app.models.notification import Notification
from app.models.user import User

logger = logging.getLogger(__name__)

VALID_NOTIFICATION_TYPES = {"checkup_reminder", "new_analysis", "system", "consultation_message"}


def create_notification(
    db: Session,
    user_id: UUID,
    title: str,
    content: str,
    notification_type: str = "system",
    scheduled_for: Optional[datetime] = None,
    commit: bool = False,
) -> Optional[Notification]:
    """Create a notification safely without breaking caller business transactions."""
    safe_type = notification_type if notification_type in VALID_NOTIFICATION_TYPES else "system"
    try:
        now = datetime.utcnow()
        item = Notification(
            user_id=user_id,
            title=title[:255],
            content=content,
            is_read=False,
            type=safe_type,
            scheduled_for=scheduled_for,
            sent_at=now,
            created_at=now,
        )
        with db.begin_nested():
            # A notification failure must roll back only the notification insert.
            db.add(item)
            db.flush()
        if commit:
            db.commit()
            db.refresh(item)
        return item
    except Exception as exc:
        logger.warning("Failed to create notification for user_id=%s error_type=%s", user_id, type(exc).__name__)
        if commit:
            db.rollback()
        return None


def notify_doctors(
    db: Session,
    title: str,
    content: str,
    notification_type: str = "system",
    exclude_user_id: Optional[UUID] = None,
    commit: bool = False,
) -> int:
    """Broadcast a notification to all active doctors (and optionally exclude one user)."""
    safe_type = notification_type if notification_type in VALID_NOTIFICATION_TYPES else "system"
    try:
        query = db.query(User.id).filter(User.role == "doctor", User.is_active.is_(True))
        if exclude_user_id is not None:
            query = query.filter(User.id != exclude_user_id)
        doctor_ids = [row[0] for row in query.all()]
        if not doctor_ids:
            return 0

        now = datetime.utcnow()
        with db.begin_nested():
            for doc_id in doctor_ids:
                db.add(
                    Notification(
                        user_id=doc_id,
                        title=title[:255],
                        content=content,
                        is_read=False,
                        type=safe_type,
                        sent_at=now,
                        created_at=now,
                    )
                )
            db.flush()
        if commit:
            db.commit()
        return len(doctor_ids)
    except Exception as exc:
        logger.warning("Failed to notify doctors error_type=%s", type(exc).__name__)
        if commit:
            db.rollback()
        return 0


def list_user_notifications(
    db: Session,
    user_id: UUID,
    unread_only: bool = False,
    limit: int = 30,
    offset: int = 0,
) -> Tuple[List[Notification], int, int]:
    """Return paginated notifications, total count, and unread count for a user."""
    base_query = db.query(Notification).filter(Notification.user_id == user_id)
    unread_count = base_query.filter(Notification.is_read.is_(False)).count()

    filtered = base_query.filter(Notification.is_read.is_(False)) if unread_only else base_query
    total = filtered.count()
    items = (
        filtered.order_by(Notification.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return items, total, unread_count


def mark_notification_read(
    db: Session,
    notification_id: UUID,
    user_id: UUID,
) -> Optional[Notification]:
    """Mark a single notification as read if owned by user_id."""
    item = (
        db.query(Notification)
        .filter(Notification.id == notification_id, Notification.user_id == user_id)
        .first()
    )
    if not item:
        return None
    if not item.is_read:
        item.is_read = True
        db.commit()
        db.refresh(item)
    return item


def mark_all_notifications_read(db: Session, user_id: UUID) -> int:
    """Mark all unread notifications for user_id as read."""
    updated = (
        db.query(Notification)
        .filter(Notification.user_id == user_id, Notification.is_read.is_(False))
        .update({Notification.is_read: True}, synchronize_session=False)
    )
    db.commit()
    return int(updated)
