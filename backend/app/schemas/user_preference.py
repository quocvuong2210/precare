from datetime import datetime
from typing import Literal, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.password_rules import validate_safe_password


LanguageCode = Literal["vi", "en"]
TextSizeMode = Literal["small", "default", "large"]
GrowthStandardPref = Literal["intergrowth_21st", "hadlock"]
PollIntervalSeconds = Literal[15, 30, 60]


class UserPreferenceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    language: LanguageCode
    text_size: TextSizeMode
    sidebar_collapsed: bool
    default_growth_standard: GrowthStandardPref
    auto_open_delta_table: bool
    popup_alerts_enabled: bool
    notification_poll_seconds: int
    updated_at: datetime


class UserPreferenceUpdate(BaseModel):
    language: Optional[LanguageCode] = None
    text_size: Optional[TextSizeMode] = None
    sidebar_collapsed: Optional[bool] = None
    default_growth_standard: Optional[GrowthStandardPref] = None
    auto_open_delta_table: Optional[bool] = None
    popup_alerts_enabled: Optional[bool] = None
    notification_poll_seconds: Optional[PollIntervalSeconds] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_new_password_rules(cls, value: str) -> str:
        return validate_safe_password(value)
