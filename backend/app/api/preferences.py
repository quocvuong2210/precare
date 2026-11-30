from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.user import User
from app.schemas.user_preference import UserPreferenceResponse, UserPreferenceUpdate
from app.services.user_preference_service import (
    get_or_create_user_preferences,
    update_user_preferences,
)

router = APIRouter()


@router.get("", response_model=UserPreferenceResponse)
def get_my_preferences(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Lấy cấu hình cá nhân của người dùng hiện tại (tự khởi tạo mặc định nếu chưa có)."""
    pref = get_or_create_user_preferences(db=db, user_id=current_user.id)
    return UserPreferenceResponse.model_validate(pref)


@router.put("", response_model=UserPreferenceResponse)
def update_my_preferences(
    payload: UserPreferenceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Cập nhật cấu hình cá nhân (ngôn ngữ, cỡ chữ, sidebar, chuẩn lâm sàng, thông báo)."""
    pref = update_user_preferences(
        db=db,
        user_id=current_user.id,
        payload=payload,
    )
    return UserPreferenceResponse.model_validate(pref)
