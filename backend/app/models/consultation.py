import uuid
from datetime import datetime
from sqlalchemy import (
    Column,
    String,
    Integer,
    Boolean,
    Text,
    DateTime,
    ForeignKey,
    CheckConstraint,
    Index,
    JSON,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.core.database import Base


class ConsultationThread(Base):
    __tablename__ = "consultation_threads"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    pregnancy_profile_id = Column(
        UUID(as_uuid=True),
        ForeignKey("pregnancy_profiles.id", ondelete="SET NULL"),
        nullable=True,
    )
    assigned_doctor_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status = Column(String(30), default="waiting", nullable=False)
    priority = Column(Integer, nullable=False, default=0, server_default="0")
    previous_thread_id = Column(UUID(as_uuid=True), ForeignKey("consultation_threads.id"), unique=True)
    subject = Column(String(255), nullable=True)
    last_message_at = Column(
        DateTime(timezone=True), default=datetime.utcnow, nullable=False, index=True
    )
    patient_unread_count = Column(Integer, default=0, nullable=False)
    doctor_unread_count = Column(Integer, default=0, nullable=False)
    created_at = Column(
        DateTime(timezone=True), default=datetime.utcnow, nullable=False
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
        nullable=False,
    )

    patient = relationship("User", foreign_keys=[patient_id])
    assigned_doctor = relationship("User", foreign_keys=[assigned_doctor_id])
    pregnancy_profile = relationship(
        "PregnancyProfile", foreign_keys=[pregnancy_profile_id]
    )
    messages = relationship(
        "ConsultationMessage",
        back_populates="thread",
        cascade="all, delete-orphan",
        order_by="ConsultationMessage.created_at",
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('waiting', 'active', 'closed')",
            name="chk_consultation_thread_status",
        ),
        CheckConstraint("priority BETWEEN 0 AND 2", name="chk_consultation_thread_priority"),
        CheckConstraint(
            "patient_unread_count >= 0",
            name="chk_patient_unread_non_negative",
        ),
        CheckConstraint(
            "doctor_unread_count >= 0",
            name="chk_doctor_unread_non_negative",
        ),
        Index(
            "uq_open_consultation_per_patient",
            "patient_id",
            unique=True,
            postgresql_where=(status.in_(["waiting", "active"])),
            sqlite_where=(status.in_(["waiting", "active"])),
        ),
    )


class ConsultationMessage(Base):
    __tablename__ = "consultation_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id = Column(
        UUID(as_uuid=True),
        ForeignKey("consultation_threads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sender_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    sender_role = Column(String(20), nullable=False)
    message_type = Column(String(30), default="text", nullable=False)
    content = Column(Text, nullable=True)
    attachment_object_key = Column(String(512), nullable=True)
    biometric_snapshot = Column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=True
    )
    is_read = Column(Boolean, default=False, nullable=False)
    read_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), default=datetime.utcnow, nullable=False, index=True
    )

    thread = relationship("ConsultationThread", back_populates="messages")
    sender = relationship("User", foreign_keys=[sender_id])

    __table_args__ = (
        CheckConstraint(
            "sender_role IN ('patient', 'doctor')",
            name="chk_consultation_msg_sender_role",
        ),
        CheckConstraint(
            "message_type IN ('text', 'image', 'biometric_snapshot', 'system')",
            name="chk_consultation_msg_type",
        ),
    )
