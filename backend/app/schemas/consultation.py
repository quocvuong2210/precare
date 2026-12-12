from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

ConsultationPriority = Literal[0, 1, 2]
ConsultationPriorityTopic = Literal[
    "abdominal_pain", "bleeding_or_fluid", "swelling_or_blood_pressure", "reduced_fetal_movement"
]


class BiometricSnapshot(BaseModel):
    ga_days: int = Field(..., ge=14, le=310)
    efw_grams: Optional[float] = Field(default=None, gt=0)
    bpd_mm: Optional[float] = Field(default=None, gt=0)
    hc_mm: Optional[float] = Field(default=None, gt=0)
    ac_mm: Optional[float] = Field(default=None, gt=0)
    fl_mm: Optional[float] = Field(default=None, gt=0)
    afi_cm: Optional[float] = Field(default=None, ge=0)
    anomaly_flags: List[str] = Field(default_factory=list)
    recorded_at: datetime


class ConsultationThreadCreateRequest(BaseModel):
    subject: Optional[str] = Field(default=None, max_length=255)


class ConsultationThreadResponse(BaseModel):
    id: UUID
    patient_id: Optional[UUID] = None
    patient_name: Optional[str] = None
    pregnancy_profile_id: Optional[UUID] = None
    current_ga_days: Optional[int] = None
    assigned_doctor_id: Optional[UUID] = None
    assigned_doctor_name: Optional[str] = None
    status: Literal["waiting", "active", "closed"]
    priority: ConsultationPriority
    previous_thread_id: Optional[UUID] = None
    subject: Optional[str] = None
    last_message_at: datetime
    last_message_preview: Optional[str] = None
    patient_unread_count: int
    doctor_unread_count: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ConsultationThreadListResponse(BaseModel):
    items: List[ConsultationThreadResponse]
    total: int
    queue_count: int
    unread_total: int


class ConsultationMessageCreate(BaseModel):
    message_type: Literal["text", "image", "biometric_snapshot"] = "text"
    content: Optional[str] = None
    attachment_object_key: Optional[str] = Field(default=None, max_length=512)
    biometric_snapshot: Optional[BiometricSnapshot] = None
    priority_topic: Optional[ConsultationPriorityTopic] = None

    @model_validator(mode="after")
    def validate_message_payload(self) -> "ConsultationMessageCreate":
        if self.priority_topic is not None and self.message_type != "text":
            raise ValueError("priority_topic is only allowed for text messages")
        if self.message_type == "text":
            if not self.content or not self.content.strip():
                raise ValueError("content is required for text messages")
        elif self.message_type == "image":
            if not self.attachment_object_key or not self.attachment_object_key.strip():
                raise ValueError("attachment_object_key is required for image messages")
        elif self.message_type == "biometric_snapshot":
            if self.biometric_snapshot is None:
                raise ValueError("biometric_snapshot is required for biometric_snapshot messages")
        return self


class ConsultationMessageResponse(BaseModel):
    id: UUID
    thread_id: UUID
    sender_id: UUID
    sender_role: Literal["patient", "doctor"]
    sender_name: Optional[str] = None
    message_type: Literal["text", "image", "biometric_snapshot", "system"]
    content: Optional[str] = None
    attachment_object_key: Optional[str] = None
    attachment_url: Optional[str] = None
    biometric_snapshot: Optional[BiometricSnapshot] = None
    is_read: bool
    read_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ConsultationMessageListResponse(BaseModel):
    items: List[ConsultationMessageResponse]
    total: int
    has_more: bool


class AttachmentUploadResponse(BaseModel):
    attachment_object_key: str
    preview_url: str


class ConsultationMarkReadResponse(BaseModel):
    thread_id: UUID
    marked_count: int
    read_at: datetime
