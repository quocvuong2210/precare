import uuid
from fastapi import HTTPException
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.user import User
from app.models.notification import Notification
from app.services.notification_service import (
    create_notification,
    notify_doctors,
    list_user_notifications,
    mark_notification_read,
    mark_all_notifications_read,
)
from app.api.notifications import (
    get_notifications,
    read_notification,
    read_all_notifications,
)


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine, tables=[User.__table__, Notification.__table__])
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _create_user(db_session, role: str = "doctor", is_active: bool = True) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"{uuid.uuid4().hex[:8]}@precare.vn",
        password_hash="hashed",
        full_name="BS. Test",
        role=role,
        is_active=is_active,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def test_create_and_notify_doctors(db_session):
    doc1 = _create_user(db_session, role="doctor", is_active=True)
    doc2 = _create_user(db_session, role="doctor", is_active=True)
    inactive_doc = _create_user(db_session, role="doctor", is_active=False)
    patient = _create_user(db_session, role="pregnant_woman", is_active=True)

    n = create_notification(
        db_session,
        user_id=doc1.id,
        title="Hồ sơ mới",
        content="Đã tạo hồ sơ thai kỳ mới.",
        notification_type="system",
        commit=True,
    )
    assert n is not None
    assert n.is_read is False

    count = notify_doctors(
        db_session,
        title="Cảnh báo L5",
        content="Phát hiện nguy cơ FGR.",
        notification_type="new_analysis",
        exclude_user_id=doc1.id,
        commit=True,
    )
    assert count == 1  # only doc2 (doc1 excluded, inactive_doc & patient skipped)

    items, total, unread = list_user_notifications(db_session, user_id=doc2.id)
    assert total == 1
    assert unread == 1
    assert items[0].title == "Cảnh báo L5"

    p_items, p_total, _ = list_user_notifications(db_session, user_id=patient.id)
    assert p_total == 0
    assert len(p_items) == 0


def test_notification_api_handlers_and_ownership(db_session):
    doc1 = _create_user(db_session, role="doctor")
    doc2 = _create_user(db_session, role="doctor")

    n1 = create_notification(
        db_session,
        user_id=doc1.id,
        title="Thông báo 1",
        content="Nội dung 1",
        notification_type="system",
        commit=True,
    )
    n2 = create_notification(
        db_session,
        user_id=doc1.id,
        title="Thông báo 2",
        content="Nội dung 2",
        notification_type="checkup_reminder",
        commit=True,
    )
    assert n1 is not None and n2 is not None

    res = get_notifications(unread_only=False, limit=30, offset=0, db=db_session, current_user=doc1)
    assert res.total == 2
    assert res.unread_count == 2

    # Ownership check: doc2 cannot mark doc1's notification as read
    with pytest.raises(HTTPException) as exc_404:
        read_notification(notification_id=n1.id, db=db_session, current_user=doc2)
    assert exc_404.value.status_code == 404

    # doc1 marks n1 as read
    updated = read_notification(notification_id=n1.id, db=db_session, current_user=doc1)
    assert updated.is_read is True

    res_unread = get_notifications(unread_only=True, limit=30, offset=0, db=db_session, current_user=doc1)
    assert res_unread.unread_count == 1
    assert len(res_unread.items) == 1

    # Mark all read
    mark_all = read_all_notifications(db=db_session, current_user=doc1)
    assert mark_all.marked_count == 1

    res_after = get_notifications(unread_only=False, limit=30, offset=0, db=db_session, current_user=doc1)
    assert res_after.unread_count == 0


def test_patient_can_list_and_read_consultation_notification(db_session):
    patient = _create_user(db_session, role="pregnant_woman")
    notification = create_notification(
        db_session,
        user_id=patient.id,
        title="Phản hồi từ bác sĩ",
        content="Bác sĩ đã phản hồi tin nhắn tư vấn của bạn.",
        notification_type="consultation_message",
        commit=True,
    )
    assert notification is not None

    response = get_notifications(unread_only=False, limit=30, offset=0, db=db_session, current_user=patient)
    assert response.unread_count == 1
    assert [(item.id, item.type) for item in response.items] == [(notification.id, "consultation_message")]

    updated = read_notification(notification_id=notification.id, db=db_session, current_user=patient)
    assert updated.is_read is True
    assert updated.type == "consultation_message"
