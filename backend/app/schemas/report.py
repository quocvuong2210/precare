from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID
from pydantic import BaseModel, Field

from app.schemas.growth_reference import GrowthStandard
from app.services.growth_reference_seeder import DEFAULT_VERSION

ReportType = Literal["doctor", "patient"]


class ReportExportRequest(BaseModel):
    standard: GrowthStandard = Field(
        "intergrowth_21st",
        description="Chuẩn tham chiếu LMS ('intergrowth_21st' hoặc 'hadlock')",
    )
    version: str = Field(
        DEFAULT_VERSION,
        description="Phiên bản bảng tham chiếu LMS",
    )
    expires_in_seconds: int = Field(
        1800,
        ge=60,
        le=86400,
        description="Thời hạn hiệu lực của Pre-signed URL (giây, mặc định 1800s)",
    )
    report_type: Optional[ReportType] = Field(
        None,
        description="Loại mẫu báo cáo ('doctor' cho bác sĩ, 'patient' cho thai phụ; mặc định theo vai trò)",
    )


class ReportExportResponse(BaseModel):
    report_id: UUID
    pregnancy_profile_id: UUID
    patient_id: UUID
    storage_key: str
    download_url: str
    expires_in_seconds: int
    file_size_bytes: int
    generated_at: datetime
    standard: GrowthStandard
    lms_version: str
    report_type: ReportType = "doctor"


class ReportHistoryItem(BaseModel):
    report_id: str
    storage_key: str
    download_url: str
    file_size_bytes: int
    created_at: datetime


class ReportHistoryListResponse(BaseModel):
    pregnancy_profile_id: UUID
    items: List[ReportHistoryItem]
    total: int
