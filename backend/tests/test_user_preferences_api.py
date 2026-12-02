import uuid
from fastapi import HTTPException
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.core.security import get_password_hash, verify_password
from app.models.user import User
from app.models.user_preference import UserPreference
from app.schemas.user_preference import ChangePasswordRequest, UserPreferenceUpdate
from app.api.preferences import get_my_preferences, update_my_preferences
from app.api.auth import change_password


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine, tables=[User.__table__, UserPreference.__table__])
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
        password_hash=get_password_hash("OldPass123!"),
        full_name="BS. Test Settings",
        role="doctor",
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def test_get_and_update_user_preferences(db_session):
    doc = _create_doctor(db_session)

    # First GET auto-creates default preferences
    prefs = get_my_preferences(db=db_session, current_user=doc)
    assert prefs.user_id == doc.id
    assert prefs.language == "vi"
    assert prefs.text_size == "default"
    assert prefs.sidebar_collapsed is False
    assert prefs.default_growth_standard == "intergrowth_21st"
    assert prefs.auto_open_delta_table is True
    assert prefs.popup_alerts_enabled is True
    assert prefs.notification_poll_seconds == 15

    # PUT partial update
    updated = update_my_preferences(
        payload=UserPreferenceUpdate(
            language="en",
            text_size="large",
            sidebar_collapsed=True,
            default_growth_standard="hadlock",
            notification_poll_seconds=30,
        ),
        db=db_session,
        current_user=doc,
    )
    assert updated.language == "en"
    assert updated.text_size == "large"
    assert updated.sidebar_collapsed is True
    assert updated.default_growth_standard == "hadlock"
    assert updated.notification_poll_seconds == 30
    assert updated.auto_open_delta_table is True


def test_change_password_validation_and_success(db_session):
    doc = _create_doctor(db_session)

    # Wrong current password -> 400
    with pytest.raises(HTTPException) as exc_400:
        change_password(
            payload=ChangePasswordRequest(
                current_password="WrongPassword!",
                new_password="NewPassword123!",
            ),
            db=db_session,
            current_user=doc,
        )
    assert exc_400.value.status_code == 400

    # Correct current password -> updates hash
    res = change_password(
        payload=ChangePasswordRequest(
            current_password="OldPass123!",
            new_password="NewPassword123!",
        ),
        db=db_session,
        current_user=doc,
    )
    assert res["success"] is True
    db_session.refresh(doc)
    assert verify_password("NewPassword123!", doc.password_hash)
