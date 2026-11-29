from datetime import datetime
from typing import List
from uuid import UUID
from pydantic import BaseModel, Field

from app.schemas.growth_reference import GrowthStandard
from app.services.growth_reference_seeder import DEFAULT_VERSION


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
