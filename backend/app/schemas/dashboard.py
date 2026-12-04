from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class DashboardKpiSummary(BaseModel):
    active_pregnancies_count: int = Field(..., ge=0)
    total_pregnancies_count: int = Field(..., ge=0)
    red_alerts_count: int = Field(..., ge=0)
    yellow_alerts_count: int = Field(..., ge=0)
    total_alerts_count: int = Field(..., ge=0)
    pending_ocr_count: int = Field(..., ge=0)
    verified_ocr_count: int = Field(..., ge=0)


class DashboardAbnormalAlertItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    pregnancy_profile_id: UUID
    patient_name: str
    ga_days: int = Field(..., ge=0)
    gestational_age_formatted: str
    severity: Literal["red", "yellow"]
    source: Literal["analysis", "trajectory", "vitals"]
    detail: str
    detail_en: str
    alert_date: Optional[str] = None


class DashboardPendingOcrItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    pregnancy_profile_id: UUID
    checkup_id: Optional[UUID] = None
    patient_name: str
    gestational_age_formatted: Optional[str] = None
    document_type: str
    file_name: Optional[str] = None
    file_type: str
    file_size_bytes: Optional[int] = None
    status: str
    extraction_method: Optional[str] = None
    ocr_confidence: Optional[float] = None
    uploaded_by_name: Optional[str] = None
    created_at: datetime


class DashboardSummaryData(BaseModel):
    kpis: DashboardKpiSummary
    abnormal_alerts: List[DashboardAbnormalAlertItem]
    pending_ocr_queue: List[DashboardPendingOcrItem]


class DashboardSummaryResponse(BaseModel):
    success: bool = True
    data: DashboardSummaryData
