import uuid
import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from starlette.requests import Request

from app.core.database import Base
from app.core.security import get_password_hash
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.user import UserSelfUpdate
from app.api.auth import update_users_me


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine, tables=[User.__table__, AuditLog.__table__])
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _create_doctor(db_session) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"doc.{uuid.uuid4().hex[:6]}@precare.vn",
        password_hash=get_password_hash("StrongPass123!"),
        full_name="BS. Ban Đầu",
        phone_number="0900000000",
        role="doctor",
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _make_request() -> Request:
    return Request({"type": "http", "headers": [], "client": ("127.0.0.1", 12345)})


def test_update_me_updates_full_name_and_phone_number(db_session):
    doctor = _create_doctor(db_session)
    payload = UserSelfUpdate(
        full_name="  BS. Nguyễn Văn A  ",
        phone_number="  0901234567  ",
    )

    updated = update_users_me(
        request=_make_request(),
        payload=payload,
        db=db_session,
        current_user=doctor,
    )

    assert updated.full_name == "BS. Nguyễn Văn A"
    assert updated.phone_number == "0901234567"

    refreshed = db_session.query(User).filter(User.id == doctor.id).first()
    assert refreshed is not None
    assert refreshed.full_name == "BS. Nguyễn Văn A"
    assert refreshed.phone_number == "0901234567"


def test_update_me_partial_update_preserves_existing(db_session):
    doctor = _create_doctor(db_session)
    payload = UserSelfUpdate(phone_number="0912345678")

    updated = update_users_me(
        request=_make_request(),
        payload=payload,
        db=db_session,
        current_user=doctor,
    )

    assert updated.full_name == "BS. Ban Đầu"
    assert updated.phone_number == "0912345678"


def test_update_me_rejects_blank_full_name():
    with pytest.raises(ValidationError):
        UserSelfUpdate(full_name="   ")
