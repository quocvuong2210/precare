from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class AdminUserItem(BaseModel):
    id: UUID
    email: str
    full_name: str
    phone_number: Optional[str] = None
    role: str
    is_active: bool
    created_at: Optional[datetime] = None


class AdminDoctorCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=255)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    phone_number: Optional[str] = Field(None, max_length=20)


class AdminUserStatusUpdateRequest(BaseModel):
    is_active: bool


class AdminAssignDoctorRequest(BaseModel):
    doctor_id: UUID


class AdminAssignDoctorResponse(BaseModel):
    profile_id: UUID
    primary_doctor_id: UUID
    primary_doctor_name: str
    updated_at: Optional[datetime] = None


class AdminAuditLogItem(BaseModel):
    id: int
    user_id: Optional[UUID] = None
    actor_role: Optional[str] = None
    action: str
    target_table: str
    target_id: UUID
    ip_address: Optional[str] = None
    accessed_at: Optional[datetime] = None
