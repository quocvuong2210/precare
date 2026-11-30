from datetime import datetime
from uuid import UUID
from sqlalchemy.orm import Session

from app.models.user_preference import UserPreference
from app.schemas.user_preference import UserPreferenceUpdate


def get_or_create_user_preferences(db: Session, user_id: UUID) -> UserPreference:
    """Fetch user preferences or create default row if missing."""
    pref = db.query(UserPreference).filter(UserPreference.user_id == user_id).first()
    if pref is not None:
        return pref

    pref = UserPreference(
        user_id=user_id,
        language="vi",
        text_size="default",
        sidebar_collapsed=False,
        default_growth_standard="intergrowth_21st",
        auto_open_delta_table=True,
        popup_alerts_enabled=True,
        notification_poll_seconds=15,
    )
    db.add(pref)
    db.commit()
    db.refresh(pref)
    return pref


def update_user_preferences(
    db: Session,
    user_id: UUID,
    payload: UserPreferenceUpdate,
) -> UserPreference:
    """Partially update user preferences."""
    pref = get_or_create_user_preferences(db, user_id)
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(pref, field, value)
    pref.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(pref)
    return pref
