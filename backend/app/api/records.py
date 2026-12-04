from typing import Optional
from datetime import datetime, timezone
import io
import logging
from uuid import UUID, uuid4
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import RoleChecker, get_db
from app.models.user import User
from app.schemas.growth_reference import BiometricMetric, GrowthStandard
from app.schemas.trajectory import TrajectoryResponse
from app.services.growth_reference_seeder import DEFAULT_VERSION
from app.core.audit import log_audit_event
from app.schemas.report import (
    ReportExportRequest,
    ReportExportResponse,
    ReportHistoryItem,
    ReportHistoryListResponse,
    ReportType,
)
from app.services.pdf_report_service import generate_pregnancy_report_pdf
from app.services.storage_service import storage_service
from app.services.trajectory_service import get_pregnancy_trajectory

logger = logging.getLogger(__name__)

router = APIRouter()


def _resolve_report_type(current_user: User, requested_type: Optional[ReportType]) -> ReportType:
    if current_user.role == "pregnant_woman":
        if requested_type == "doctor":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Thai phụ chỉ được xuất mẫu báo cáo giản lược dành cho bệnh nhân.",
            )
        return "patient"
    return requested_type or "doctor"


@router.get(
    "/{record_id}/trajectory",
    response_model=TrajectoryResponse,
    status_code=status.HTTP_200_OK,
)
def get_record_trajectory(
    record_id: UUID,
    metric: BiometricMetric = Query("efw", description="Chỉ số sinh trắc (crl | bpd | hc | ac | fl | efw)"),
    standard: GrowthStandard = Query("intergrowth_21st", description="Chuẩn tham chiếu (intergrowth_21st | hadlock)"),
    version: str = Query(DEFAULT_VERSION, description="Phiên bản bảng tham chiếu LMS"),
    min_ga_days: Optional[int] = Query(None, ge=14, le=310),
    max_ga_days: Optional[int] = Query(None, ge=14, le=310),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin", "pregnant_woman"])),
):
    """
    Trả về chuỗi điểm đo sinh trắc theo tuổi thai, độ lệch Delta (so với P50 & lần khám trước),
    cảnh báo tụt > 20 bách phân vị, và đường cong chuẩn LMS (3rd, 10th, 50th, 90th, 97th).
    """
    if min_ga_days is not None and max_ga_days is not None and min_ga_days > max_ga_days:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="min_ga_days không được lớn hơn max_ga_days.",
        )

    try:
        profile, trajectory = get_pregnancy_trajectory(
            db=db,
            pregnancy_profile_id=record_id,
            metric=metric,
            standard=standard,
            version=version,
            min_ga_days=min_ga_days,
            max_ga_days=max_ga_days,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy hồ sơ thai kỳ.",
        ) from exc

    if current_user.role == "pregnant_woman" and profile.patient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xem quỹ đạo tăng trưởng của hồ sơ này.",
        )

    return trajectory


@router.post(
    "/{record_id}/export-pdf",
    response_model=ReportExportResponse,
    status_code=status.HTTP_200_OK,
    summary="Kết xuất báo cáo lâm sàng PDF, lưu lên MinIO/S3 và trả về Pre-signed URL",
)
def export_record_pdf(
    record_id: UUID,
    request: Request,
    payload: ReportExportRequest = Body(default_factory=ReportExportRequest),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin", "pregnant_woman"])),
):
    report_id = uuid4()
    effective_report_type = _resolve_report_type(current_user, payload.report_type)
    try:
        pdf_bytes, trajectory = generate_pregnancy_report_pdf(
            db=db,
            pregnancy_profile_id=record_id,
            report_id=report_id,
            standard=payload.standard,
            version=payload.version,
            report_type=effective_report_type,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy hồ sơ thai kỳ.",
        ) from exc

    if current_user.role == "pregnant_woman" and trajectory.patient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xuất báo cáo của hồ sơ này.",
        )

    try:
        storage_key = storage_service.upload_clinical_report_pdf(
            file_bytes=pdf_bytes,
            patient_id=trajectory.patient_id,
            pregnancy_profile_id=record_id,
            report_uuid=report_id,
        )
        download_url = storage_service.generate_presigned_view_url(
            storage_key=storage_key,
            expires_in_seconds=payload.expires_in_seconds,
        )
    except Exception as exc:
        logger.exception("Failed to upload clinical PDF report for record_id=%s", record_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể lưu trữ báo cáo PDF lên MinIO/S3. Vui lòng thử lại sau.",
        ) from exc

    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="EXPORT_CLINICAL_PDF_REPORT",
        target_table="pregnancy_profiles",
        target_id=record_id,
        request=request,
    )

    return ReportExportResponse(
        report_id=report_id,
        pregnancy_profile_id=record_id,
        patient_id=trajectory.patient_id,
        storage_key=storage_key,
        download_url=download_url,
        expires_in_seconds=payload.expires_in_seconds,
        file_size_bytes=len(pdf_bytes),
        generated_at=datetime.now(timezone.utc),
        standard=payload.standard,
        lms_version=payload.version,
        report_type=effective_report_type,
    )


@router.get(
    "/{record_id}/export-pdf/download",
    status_code=status.HTTP_200_OK,
    summary="Tải trực tiếp file báo cáo PDF lâm sàng",
)
def download_record_pdf(
    record_id: UUID,
    standard: GrowthStandard = Query("intergrowth_21st"),
    version: str = Query(DEFAULT_VERSION),
    report_type: Optional[ReportType] = Query(None, description="Loại mẫu báo cáo (doctor | patient)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin", "pregnant_woman"])),
):
    report_id = uuid4()
    effective_report_type = _resolve_report_type(current_user, report_type)
    try:
        pdf_bytes, trajectory = generate_pregnancy_report_pdf(
            db=db,
            pregnancy_profile_id=record_id,
            report_id=report_id,
            standard=standard,
            version=version,
            report_type=effective_report_type,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy hồ sơ thai kỳ.",
        ) from exc

    if current_user.role == "pregnant_woman" and trajectory.patient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền tải báo cáo của hồ sơ này.",
        )

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="precare-report-{record_id}.pdf"'
        },
    )


@router.get(
    "/{record_id}/reports",
    response_model=ReportHistoryListResponse,
    status_code=status.HTTP_200_OK,
    summary="Danh sách lịch sử báo cáo PDF đã xuất của hồ sơ thai kỳ",
)
def list_record_reports(
    record_id: UUID,
    expires_in_seconds: int = Query(1800, ge=60, le=86400),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin", "pregnant_woman"])),
):
    try:
        profile, _ = get_pregnancy_trajectory(
            db=db,
            pregnancy_profile_id=record_id,
            metric="efw",
            standard="intergrowth_21st",
            version=DEFAULT_VERSION,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy hồ sơ thai kỳ.",
        ) from exc

    if current_user.role == "pregnant_woman" and profile.patient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xem lịch sử báo cáo của hồ sơ này.",
        )

    try:
        raw_items = storage_service.list_clinical_report_pdfs(
            patient_id=profile.patient_id,
            pregnancy_profile_id=record_id,
        )
        items = [
            ReportHistoryItem(
                report_id=item["report_id"],
                storage_key=item["storage_key"],
                download_url=storage_service.generate_presigned_view_url(
                    storage_key=item["storage_key"],
                    expires_in_seconds=expires_in_seconds,
                ),
                file_size_bytes=item["file_size_bytes"],
                created_at=item["created_at"] or datetime.now(timezone.utc),
            )
            for item in raw_items
        ]
    except Exception:
        logger.exception("Failed to list clinical PDF reports for record_id=%s", record_id)
        items = []

    return ReportHistoryListResponse(
        pregnancy_profile_id=record_id,
        items=items,
        total=len(items),
    )
