import uuid
from datetime import date, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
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
    build_message_response,
    claim_thread,
    close_thread,
    create_message,
    get_or_create_patient_thread,
    list_messages,
    list_threads_for_user,
    mark_thread_read,
    release_thread,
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
    thread = get_or_create_patient_thread(
        db_session, patient_id=patient.id, subject="Hoi ve dau bung"
    )
    assert thread.id is not None
    assert thread.patient_id == patient.id
    assert thread.pregnancy_profile_id is None
    assert thread.assigned_doctor_id is None
    assert thread.status == "waiting"
    assert thread.subject == "Hoi ve dau bung"

    # Calling again returns the same open thread (idempotent get-or-create)
    same_thread = get_or_create_patient_thread(db_session, patient_id=patient.id)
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

    thread = get_or_create_patient_thread(
        db_session, patient_id=patient.id, subject="Tu van tuan 32"
    )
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

    thread = get_or_create_patient_thread(db_session, patient_id=patient.id)
    assert thread.status == "waiting"

    claimed = claim_thread(db_session, thread_id=thread.id, doctor=doctor_a)
    assert claimed.status == "active"
    assert claimed.assigned_doctor_id == doctor_a.id

    with pytest.raises(ConsultationConflictError):
        claim_thread(db_session, thread_id=thread.id, doctor=doctor_b)

    db_session.refresh(profile)
    assert profile.primary_doctor_id is None


def test_doctor_cannot_send_message_to_unclaimed_waiting_thread(db_session, patient, doctor_a):
    thread = get_or_create_patient_thread(db_session, patient_id=patient.id)
    patient_msg = create_message(
        db_session,
        thread_id=thread.id,
        sender=patient,
        payload=ConsultationMessageCreate(message_type="text", content="Bac si oi giup em"),
    )
    assert patient_msg.id is not None

    # Doctor can preview (read-only) a waiting thread
    items, total = list_messages(db_session, thread_id=thread.id, user=doctor_a)
    assert total == 1
    assert items[0].id == patient_msg.id

    # Doctor cannot send a message until claiming the thread
    with pytest.raises(ConsultationForbiddenError):
        create_message(
            db_session,
            thread_id=thread.id,
            sender=doctor_a,
            payload=ConsultationMessageCreate(message_type="text", content="Chao em"),
        )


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

    thread = get_or_create_patient_thread(db_session, patient_id=patient.id)
    msg = create_message(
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


def test_release_close_mark_read_and_presigned_url(db_session, patient, doctor_a):
    thread = get_or_create_patient_thread(db_session, patient_id=patient.id)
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

    items, total = list_messages(db_session, thread_id=thread.id, user=doctor_a)
    assert total == 1
    with patch(
        "app.services.consultation_service.storage_service.generate_presigned_view_url",
        return_value="https://minio.local/signed-url",
    ) as mock_presign:
        resp = build_message_response(items[0], sender_name=patient.full_name)
        assert resp.attachment_url == "https://minio.local/signed-url"
        mock_presign.assert_called_once_with(items[0].attachment_object_key)

    marked = mark_thread_read(db_session, thread_id=thread.id, user=doctor_a)
    assert marked == 1
    db_session.refresh(thread)
    assert thread.doctor_unread_count == 0

    released = release_thread(db_session, thread_id=thread.id, doctor=doctor_a)
    assert released.status == "waiting"
    assert released.assigned_doctor_id is None

    queue_threads, queue_total = list_threads_for_user(db_session, user=doctor_a, scope="queue")
    assert queue_total == 1
    assert queue_threads[0].id == thread.id

    closed = close_thread(db_session, thread_id=thread.id, user=patient)
    assert closed.status == "closed"
