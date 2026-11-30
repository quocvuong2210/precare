import uuid
from datetime import datetime
from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from app.core.database import Base


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    language = Column(String(10), nullable=False, default="vi")
    text_size = Column(String(20), nullable=False, default="default")
    sidebar_collapsed = Column(Boolean, nullable=False, default=False)
    default_growth_standard = Column(String(30), nullable=False, default="intergrowth_21st")
    auto_open_delta_table = Column(Boolean, nullable=False, default=True)
    popup_alerts_enabled = Column(Boolean, nullable=False, default=True)
    notification_poll_seconds = Column(Integer, nullable=False, default=15)
    created_at = Column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint("language IN ('vi', 'en')", name="chk_user_pref_language"),
        CheckConstraint("text_size IN ('small', 'default', 'large')", name="chk_user_pref_text_size"),
        CheckConstraint(
            "default_growth_standard IN ('intergrowth_21st', 'hadlock')",
            name="chk_user_pref_growth_standard",
        ),
        CheckConstraint(
            "notification_poll_seconds IN (15, 30, 60)",
            name="chk_user_pref_poll_seconds",
        ),
    )
