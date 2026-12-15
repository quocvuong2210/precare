from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import RoleChecker, get_db
from app.models.user import User
from app.schemas.dashboard import DashboardSummaryResponse
from app.services.dashboard_service import get_doctor_dashboard_summary

router = APIRouter()


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    status_code=status.HTTP_200_OK,
)
def get_dashboard_summary(
    alerts_limit: int = Query(8, ge=1, le=50),
    queue_limit: int = Query(8, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin"])),
):
    """
    Trả về dữ liệu tổng quan Doctor Dashboard trong một request duy nhất:
    - KPI Cards (thai phụ đang theo dõi, cảnh báo Đỏ/Vàng, phiếu chờ xác nhận OCR)
    - Hàng đợi cảnh báo bất thường gần đây
    - Hàng đợi phiếu khám chờ xác nhận OCR
    """
    data = get_doctor_dashboard_summary(
        db=db,
        doctor_id=current_user.id if current_user.role == "doctor" else None,
        alerts_limit=alerts_limit,
        queue_limit=queue_limit,
    )
    return DashboardSummaryResponse(success=True, data=data)
