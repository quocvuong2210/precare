import uuid
from datetime import date, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.audit_log import AuditLog
from app.models.biometric_data import BiometricData  # noqa: F401
from app.models.checkup import Checkup  # noqa: F401
from app.models.consultation import ConsultationMessage, ConsultationThread
from app.models.deletion_request import DeletionRequest  # noqa: F401
from app.models.notification import Notification
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile  # noqa: F401
from app.models.user import User
from app.schemas.consultation import BiometricSnapshot, ConsultationMessageCreate
from app.services.consultation_service import (
    ConsultationConflictError,
    ConsultationForbiddenError,
    ConsultationThreadNotClaimedError,
    ConsultationValidationError,
    build_message_response,
    build_thread_response,
    build_thread_responses,
    claim_thread,
    close_thread,
    create_message,
    get_or_create_patient_thread,
    handoff_thread,
    list_messages,
    list_threads_for_user,
    mark_thread_read,
    upload_thread_attachment,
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
            AuditLog.__table__,
            PregnancyProfile.__table__,
            Notification.__table__,
            ConsultationThread.__table__,
            ConsultationMessage.__table__,
        ],
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _create_user(db_session, role: str, full_name: str) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"{role}-{uuid.uuid4().hex[:8]}@precare.vn",
        password_hash="hashed",
        full_name=full_name,
        role=role,
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def patient(db_session) -> User:
    return _create_user(db_session, "pregnant_woman", "Thai phu A")


@pytest.fixture()
def doctor_a(db_session) -> User:
    return _create_user(db_session, "doctor", "BS. Nguyen A")


@pytest.fixture()
def doctor_b(db_session) -> User:
    return _create_user(db_session, "doctor", "BS. Tran B")


def test_get_or_create_thread_without_pregnancy_profile_goes_to_queue(db_session, patient):
    thread, created = get_or_create_patient_thread(
        db_session, patient_id=patient.id, subject="Hoi ve dau bung"
    )
    assert created is True
    assert thread.id is not None
    assert thread.patient_id == patient.id
    assert thread.pregnancy_profile_id is None
    assert thread.assigned_doctor_id is None
    assert thread.status == "waiting"
    assert thread.subject == "Hoi ve dau bung"

    # Calling again returns the same open thread (idempotent get-or-create)
    same_thread, created_again = get_or_create_patient_thread(db_session, patient_id=patient.id)
    assert created_again is False
    assert same_thread.id == thread.id


def test_get_or_create_thread_with_primary_doctor_is_active(db_session, patient, doctor_a):
    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor_a.id,
        edd=date.today() + timedelta(days=54),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    thread, created = get_or_create_patient_thread(
        db_session, patient_id=patient.id, subject="Tu van tuan 32"
    )
    assert created is True
    assert thread.pregnancy_profile_id == profile.id
    assert thread.assigned_doctor_id == doctor_a.id
    assert thread.status == "active"


def test_claim_thread_race_condition_returns_conflict(db_session, patient, doctor_a, doctor_b):
    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=None,
        edd=date.today() + timedelta(days=60),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    assert thread.status == "waiting"

    claimed = claim_thread(db_session, thread_id=thread.id, doctor=doctor_a)
    assert claimed.status == "active"
    assert claimed.assigned_doctor_id == doctor_a.id

    with pytest.raises(ConsultationConflictError):
        claim_thread(db_session, thread_id=thread.id, doctor=doctor_b)

    db_session.refresh(profile)
    assert profile.primary_doctor_id is None


def test_doctor_cannot_send_message_to_unclaimed_waiting_thread(db_session, patient, doctor_a):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    patient_msg, _ = create_message(
        db_session,
        thread_id=thread.id,
        sender=patient,
        payload=ConsultationMessageCreate(message_type="text", content="Bac si oi giup em"),
    )
    assert patient_msg.id is not None

    with pytest.raises(ConsultationForbiddenError):
        list_messages(db_session, thread_id=thread.id, user=doctor_a)

    # Doctor cannot send a message until claiming the thread (409 THREAD_NOT_CLAIMED)
    with pytest.raises(ConsultationThreadNotClaimedError) as exc_info:
        create_message(
            db_session,
            thread_id=thread.id,
            sender=doctor_a,
            payload=ConsultationMessageCreate(message_type="text", content="Chao em"),
        )
    assert exc_info.value.status_code == 409


def test_create_message_increments_unread_and_creates_notification(db_session, patient, doctor_a):
    profile = PregnancyProfile(
        id=uuid.uuid4(),
        patient_id=patient.id,
        primary_doctor_id=doctor_a.id,
        edd=date.today() + timedelta(days=54),
        status="active",
    )
    db_session.add(profile)
    db_session.commit()

    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    msg, thread = create_message(
        db_session,
        thread_id=thread.id,
        sender=patient,
        payload=ConsultationMessageCreate(
            message_type="biometric_snapshot",
            content="Chi so hom nay",
            biometric_snapshot=BiometricSnapshot(
                ga_days=226,
                efw_grams=1850.0,
                ac_mm=278.5,
                anomaly_flags=[],
                recorded_at=datetime.utcnow(),
            ),
        ),
    )
    db_session.refresh(thread)
    assert thread.doctor_unread_count == 1
    assert thread.patient_unread_count == 0
    assert msg.sender_role == "patient"

    notif = (
        db_session.query(Notification)
        .filter(
            Notification.user_id == doctor_a.id,
            Notification.type == "consultation_message",
        )
        .first()
    )
    assert notif is not None


@pytest.mark.parametrize("assigned", [False, True], ids=["queue", "assigned"])
def test_message_is_saved_if_notification_insert_fails(db_session, patient, doctor_a, assigned):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    thread_id = thread.id
    if assigned:
        claim_thread(db_session, thread_id=thread_id, doctor=doctor_a)

    db_session.execute(text("""
        CREATE TEMP TRIGGER reject_consultation_notification
        BEFORE INSERT ON notifications
        WHEN NEW.type = 'consultation_message'
        BEGIN
            SELECT RAISE(ABORT, 'Legacy notifications type constraint');
        END;
    """))

    message, updated_thread = create_message(
        db_session,
        thread_id=thread_id,
        sender=patient,
        payload=ConsultationMessageCreate(message_type="text", content="Synthetic test message"),
    )

    for user in ((patient, doctor_a) if assigned else (patient,)):
        messages, total, _ = list_messages(db_session, thread_id=thread_id, user=user)
        assert total == 1
        assert messages[0].id == message.id
        assert messages[0].content == "Synthetic test message"
    assert updated_thread.doctor_unread_count == 1
    assert db_session.query(Notification).filter_by(type="consultation_message").count() == 0


def test_release_close_mark_read_and_presigned_url(db_session, patient, doctor_a, doctor_b):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    claim_thread(db_session, thread_id=thread.id, doctor=doctor_a)

    create_message(
        db_session,
        thread_id=thread.id,
        sender=patient,
        payload=ConsultationMessageCreate(
            message_type="image",
            attachment_object_key=f"consultations/{thread.id}/sample.jpg",
        ),
    )

    items, total, _ = list_messages(db_session, thread_id=thread.id, user=doctor_a)
    assert total == 1
    with patch(
        "app.services.consultation_service.storage_service.generate_presigned_view_url",
        return_value="https://minio.local/signed-url",
    ) as mock_presign:
        resp = build_message_response(items[0], sender_name=patient.full_name)
        assert resp.attachment_url == "https://minio.local/signed-url"
        mock_presign.assert_called_once_with(items[0].attachment_object_key)

    marked, _ = mark_thread_read(db_session, thread_id=thread.id, user=doctor_a)
    assert marked == 1
    db_session.refresh(thread)
    assert thread.doctor_unread_count == 0

    archived, released, created = handoff_thread(db_session, thread_id=thread.id, user=doctor_a, patient_requested=False)
    assert created is True
    assert archived.status == "closed"
    assert released.status == "waiting"
    assert released.assigned_doctor_id is None
    assert released.previous_thread_id == thread.id

    _, excluded_total = list_threads_for_user(db_session, user=doctor_a, scope="queue")
    assert excluded_total == 0
    queue_threads, queue_total = list_threads_for_user(db_session, user=doctor_b, scope="queue")
    assert queue_total == 1
    assert queue_threads[0].id == released.id

    closed = close_thread(db_session, thread_id=thread.id, user=patient)
    assert closed.status == "closed"


def test_create_message_rejects_invalid_or_cross_thread_attachment_key(db_session, patient):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    other_thread_id = uuid.uuid4()

    # Cross-thread object key (IDOR)
    with pytest.raises(ConsultationValidationError):
        create_message(
            db_session,
            thread_id=thread.id,
            sender=patient,
            payload=ConsultationMessageCreate(
                message_type="image",
                attachment_object_key=f"consultations/{other_thread_id}/evil.jpg",
            ),
        )

    # Path traversal
    with pytest.raises(ConsultationValidationError):
        create_message(
            db_session,
            thread_id=thread.id,
            sender=patient,
            payload=ConsultationMessageCreate(
                message_type="image",
                attachment_object_key=f"consultations/{thread.id}/../secret.jpg",
            ),
        )

    # attachment_object_key attached to non-image message
    with pytest.raises(ConsultationValidationError):
        create_message(
            db_session,
            thread_id=thread.id,
            sender=patient,
            payload=ConsultationMessageCreate(
                message_type="text",
                content="Hello",
                attachment_object_key=f"consultations/{thread.id}/pic.jpg",
            ),
        )


def test_upload_thread_attachment_valid_and_closed_thread(db_session, patient, doctor_a):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)

    with patch("app.services.consultation_service.storage_service") as mock_storage:
        mock_storage.bucket_name = "test-bucket"
        mock_storage.generate_presigned_view_url.return_value = "https://minio.local/preview"

        res = upload_thread_attachment(
            db_session,
            thread_id=thread.id,
            user=patient,
            file_bytes=b"fake-jpeg-bytes",
            original_filename="ultrasound.jpg",
            content_type="image/jpeg",
        )
        assert res.attachment_object_key.startswith(f"consultations/{thread.id}/")
        assert res.attachment_object_key.endswith(".jpg")
        assert res.preview_url == "https://minio.local/preview"
        mock_storage.client.put_object.assert_called_once()

    close_thread(db_session, thread_id=thread.id, user=patient)

    with pytest.raises(ConsultationConflictError):
        upload_thread_attachment(
            db_session,
            thread_id=thread.id,
            user=patient,
            file_bytes=b"fake-jpeg-bytes",
            original_filename="ultrasound.jpg",
            content_type="image/jpeg",
        )


def test_create_message_on_closed_thread_returns_conflict(db_session, patient):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    close_thread(db_session, thread_id=thread.id, user=patient)

    with pytest.raises(ConsultationConflictError):
        create_message(
            db_session,
            thread_id=thread.id,
            sender=patient,
            payload=ConsultationMessageCreate(message_type="text", content="Tin nhan muon"),
        )


def test_list_messages_before_id_pagination_and_tie_break(db_session, patient):
    thread, _ = get_or_create_patient_thread(db_session, patient_id=patient.id)
    same_ts = datetime(2026, 12, 6, 9, 0, 0)
    ids = sorted([uuid.uuid4(), uuid.uuid4(), uuid.uuid4()])

    for idx, msg_id in enumerate(ids):
        db_session.add(
            ConsultationMessage(
                id=msg_id,
                thread_id=thread.id,
                sender_id=patient.id,
                sender_role="patient",
                message_type="text",
                content=f"msg-{idx}",
                is_read=False,
                created_at=same_ts,
            )
        )
    db_session.commit()

    # Latest 2 messages (ids[1], ids[2]) in chronological ASC order
    latest, total, has_more_latest = list_messages(db_session, thread_id=thread.id, user=patient, limit=2)
    assert total == 3
    assert has_more_latest is True
    assert [m.id for m in latest] == [ids[1], ids[2]]

    # Cursor before ids[2] returns [ids[0], ids[1]]
    older, total_older, has_more_older = list_messages(
        db_session, thread_id=thread.id, user=patient, limit=2, before_id=ids[2]
    )
    assert total_older == 3
    assert has_more_older is False
    assert [m.id for m in older] == [ids[0], ids[1]]

    # Non-existent before_id returns empty list instead of latest messages
    missing, total_missing, has_more_missing = list_messages(
        db_session, thread_id=thread.id, user=patient, limit=2, before_id=uuid.uuid4()
    )
    assert total_missing == 3
    assert has_more_missing is False
    assert missing == []


def test_list_threads_for_user_filters(db_session, doctor_a):
    p1 = _create_user(db_session, "pregnant_woman", "Nguyen Thi Lan")
    p2 = _create_user(db_session, "pregnant_woman", "Tran Thi Mai")

    t1, _ = get_or_create_patient_thread(db_session, patient_id=p1.id)
    t2, _ = get_or_create_patient_thread(db_session, patient_id=p2.id)
    claim_thread(db_session, thread_id=t1.id, doctor=doctor_a)

    mine_items, mine_total = list_threads_for_user(db_session, user=doctor_a, scope="mine")
    assert mine_total == 1
    assert mine_items[0].id == t1.id

    queue_items, queue_total = list_threads_for_user(db_session, user=doctor_a, scope="queue")
    assert queue_total == 1
    assert queue_items[0].id == t2.id

    all_items, all_total = list_threads_for_user(db_session, user=doctor_a, scope="all")
    assert all_total == 2
    assert len(all_items) == 2

    search_items, search_total = list_threads_for_user(
        db_session, user=doctor_a, scope="all", search="Lan"
    )
    assert search_total == 1
    assert search_items[0].id == t1.id

    active_items, active_total = list_threads_for_user(
        db_session, user=doctor_a, scope="all", status_filter="active"
    )
    assert active_total == 1
    assert active_items[0].id == t1.id


def test_build_thread_responses_batch_fetches_latest_message(db_session, doctor_a):
    assert build_thread_responses(db_session, []) == []

    p1 = _create_user(db_session, "pregnant_woman", "Patient One")
    p2 = _create_user(db_session, "pregnant_woman", "Patient Two")
    t1, _ = get_or_create_patient_thread(db_session, patient_id=p1.id)
    t2, _ = get_or_create_patient_thread(db_session, patient_id=p2.id)

    create_message(
        db_session,
        thread_id=t1.id,
        sender=p1,
        payload=ConsultationMessageCreate(message_type="text", content="First message"),
    )
    create_message(
        db_session,
        thread_id=t1.id,
        sender=p1,
        payload=ConsultationMessageCreate(message_type="text", content="Latest message"),
    )

    items, _ = list_threads_for_user(db_session, user=doctor_a, scope="queue")
    responses = build_thread_responses(db_session, items)
    by_id = {r.id: r for r in responses}
    assert by_id[t1.id].last_message_preview == "Latest message"
    assert by_id[t2.id].last_message_preview is None

    single = build_thread_response(db_session, t1)
    assert single.last_message_preview == "Latest message"
