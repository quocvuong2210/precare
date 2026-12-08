import uuid
import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.user import User
from app.models.pregnancy_profile import PregnancyProfile
from app.models.checkup import Checkup  # noqa: F401
from app.models.biometric_data import BiometricData  # noqa: F401
from app.models.deletion_request import DeletionRequest  # noqa: F401
from app.models.uploaded_file import UploadedFile  # noqa: F401
from app.models.notification import Notification
from app.models.consultation import ConsultationThread, ConsultationMessage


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


@pytest.fixture()
def sample_patient(db_session) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"patient-{uuid.uuid4().hex[:8]}@precare.vn",
        password_hash="hashed",
        full_name="Thai phu Test",
        role="pregnant_woman",
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def sample_doctor(db_session) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"doctor-{uuid.uuid4().hex[:8]}@precare.vn",
        password_hash="hashed",
        full_name="BS. Test",
        role="doctor",
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def test_single_open_thread_per_patient_constraint(db_session, sample_patient):
    t1 = ConsultationThread(patient_id=sample_patient.id, status="waiting")
    db_session.add(t1)
    db_session.commit()

    t2 = ConsultationThread(patient_id=sample_patient.id, status="active")
    db_session.add(t2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_closed_thread_allows_new_open_thread(db_session, sample_patient):
    t1 = ConsultationThread(patient_id=sample_patient.id, status="closed")
    db_session.add(t1)
    db_session.commit()

    t2 = ConsultationThread(patient_id=sample_patient.id, status="waiting")
    db_session.add(t2)
    db_session.commit()
    assert t2.id is not None


def test_consultation_message_with_biometric_snapshot(db_session, sample_patient):
    thread = ConsultationThread(patient_id=sample_patient.id, status="waiting")
    db_session.add(thread)
    db_session.commit()

    msg = ConsultationMessage(
        thread_id=thread.id,
        sender_id=sample_patient.id,
        sender_role="patient",
        message_type="biometric_snapshot",
        content="Ket qua sieu am",
        biometric_snapshot={"ga_days": 226, "ac_mm": 278.5, "anomaly_flags": []},
    )
    db_session.add(msg)
    db_session.commit()
    db_session.refresh(msg)
    assert msg.biometric_snapshot["ga_days"] == 226
    assert msg.is_read is False


def test_notification_accepts_consultation_message_type(db_session, sample_doctor):
    n = Notification(
        user_id=sample_doctor.id,
        title="Thắc mắc mới",
        content="Thai phụ vừa gửi câu hỏi",
        type="consultation_message",
    )
    db_session.add(n)
    db_session.commit()
    assert n.type == "consultation_message"
