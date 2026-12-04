from datetime import date
from typing import Dict, List, Optional
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.models.analysis_result import AnalysisResult
from app.models.checkup import Checkup
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.schemas.dashboard import (
    DashboardAbnormalAlertItem,
    DashboardKpiSummary,
    DashboardPendingOcrItem,
    DashboardSummaryData,
)
from app.services.checkup_service import evaluate_blood_pressure
from app.services.trajectory_service import get_pregnancy_trajectory


def _format_ga_from_days(ga_days: int) -> str:
    safe_days = max(0, ga_days)
    weeks, rem = divmod(safe_days, 7)
    return f"{weeks}w{rem}d"


def _estimate_ga_days_from_edd(edd: Optional[date]) -> int:
    if not edd:
        return 0
    days_until = (edd - date.today()).days
    return max(0, min(315, 280 - days_until))


def _extract_ocr_confidence(raw_payload: Optional[dict], status: str) -> Optional[float]:
    if not isinstance(raw_payload, dict):
        return 0.0 if status == "failed" else None
    scores = raw_payload.get("confidence_scores")
    if isinstance(scores, dict) and scores:
        numeric_vals = [
            float(v) for v in scores.values() if isinstance(v, (int, float))
        ]
        if numeric_vals:
            avg = sum(numeric_vals) / len(numeric_vals)
            return round(avg * 100.0 if avg <= 1.0 else avg, 1)
    return 0.0 if status == "failed" else 98.0


def _extract_extraction_method(raw_payload: Optional[dict]) -> Optional[str]:
    if not isinstance(raw_payload, dict):
        return None
    method = raw_payload.get("extraction_method")
    if isinstance(method, str) and method:
        return method
    meta = raw_payload.get("metadata")
    if isinstance(meta, dict):
        engine = meta.get("engine")
        if isinstance(engine, str) and engine:
            return engine
    return None


def get_doctor_dashboard_summary(
    db: Session,
    alerts_limit: int = 8,
    queue_limit: int = 8,
) -> DashboardSummaryData:
    """
    Tổng hợp dữ liệu Doctor Dashboard từ PostgreSQL trong một lần gọi API:
    - KPI: tổng số thai phụ đang theo dõi, số ca cảnh báo Đỏ/Vàng, số phiếu chờ xác nhận OCR.
    - Hàng đợi 1: danh sách thai phụ có cảnh báo bất thường gần đây (Red trước Yellow).
    - Hàng đợi 2: danh sách phiếu khám mới tải lên chờ xác nhận OCR.
    """
    total_pregnancies_count = (
        db.query(func.count(PregnancyProfile.id))
        .filter(PregnancyProfile.is_deleted == False)
        .scalar()
        or 0
    )

    active_profiles: List[PregnancyProfile] = (
        db.query(PregnancyProfile)
        .options(joinedload(PregnancyProfile.patient))
        .filter(
            PregnancyProfile.is_deleted == False,
            PregnancyProfile.status == "active",
        )
        .all()
    )
    active_pregnancies_count = len(active_profiles)

    # OCR verification counts (only non-deleted profiles)
    pending_ocr_count = (
        db.query(func.count(UploadedFile.id))
        .join(
            PregnancyProfile,
            UploadedFile.pregnancy_profile_id == PregnancyProfile.id,
        )
        .filter(
            PregnancyProfile.is_deleted == False,
            UploadedFile.status != "verified",
        )
        .scalar()
        or 0
    )

    verified_ocr_count = (
        db.query(func.count(UploadedFile.id))
        .join(
            PregnancyProfile,
            UploadedFile.pregnancy_profile_id == PregnancyProfile.id,
        )
        .filter(
            PregnancyProfile.is_deleted == False,
            UploadedFile.status == "verified",
        )
        .scalar()
        or 0
    )

    pending_files: List[UploadedFile] = (
        db.query(UploadedFile)
        .options(
            joinedload(UploadedFile.pregnancy_profile).joinedload(
                PregnancyProfile.patient
            ),
            joinedload(UploadedFile.uploader),
        )
        .join(
            PregnancyProfile,
            UploadedFile.pregnancy_profile_id == PregnancyProfile.id,
        )
        .filter(
            PregnancyProfile.is_deleted == False,
            UploadedFile.status != "verified",
        )
        .order_by(UploadedFile.created_at.desc())
        .limit(queue_limit)
        .all()
    )

    pending_ocr_queue: List[DashboardPendingOcrItem] = []
    for f in pending_files:
        profile = f.pregnancy_profile
        patient_name = (
            profile.patient.full_name
            if profile and profile.patient
            else "Thai phụ"
        )
        ga_days = _estimate_ga_days_from_edd(profile.edd if profile else None)
        pending_ocr_queue.append(
            DashboardPendingOcrItem(
                id=f.id,
                pregnancy_profile_id=f.pregnancy_profile_id,
                checkup_id=f.checkup_id,
                patient_name=patient_name,
                gestational_age_formatted=_format_ga_from_days(ga_days) if ga_days > 0 else None,
                document_type=f.document_type,
                file_name=f.file_name,
                file_type=f.file_type,
                file_size_bytes=f.file_size_bytes,
                status=f.status,
                extraction_method=_extract_extraction_method(f.ocr_raw_payload),
                ocr_confidence=_extract_ocr_confidence(f.ocr_raw_payload, f.status),
                uploaded_by_name=f.uploader.full_name if f.uploader else None,
                created_at=f.created_at,
            )
        )

    # Evaluate abnormal alerts across all active pregnancies
    active_ids = [p.id for p in active_profiles]
    latest_analysis_by_profile: Dict[UUID, AnalysisResult] = {}
    latest_checkup_by_profile: Dict[UUID, Checkup] = {}

    if active_ids:
        all_analyses = (
            db.query(AnalysisResult)
            .filter(AnalysisResult.pregnancy_profile_id.in_(active_ids))
            .order_by(AnalysisResult.analyzed_at.desc())
            .all()
        )
        for ar in all_analyses:
            if ar.pregnancy_profile_id not in latest_analysis_by_profile:
                latest_analysis_by_profile[ar.pregnancy_profile_id] = ar

        all_checkups = (
            db.query(Checkup)
            .filter(
                Checkup.pregnancy_profile_id.in_(active_ids),
                Checkup.is_deleted == False,
            )
            .order_by(Checkup.checkup_date.desc(), Checkup.created_at.desc())
            .all()
        )
        for chk in all_checkups:
            if chk.pregnancy_profile_id not in latest_checkup_by_profile:
                latest_checkup_by_profile[chk.pregnancy_profile_id] = chk

    alerts: List[DashboardAbnormalAlertItem] = []

    for profile in active_profiles:
        patient_name = profile.patient.full_name if profile.patient else "Thai phụ"
        latest_checkup = latest_checkup_by_profile.get(profile.id)
        latest_analysis = latest_analysis_by_profile.get(profile.id)

        default_ga_days = (
            latest_checkup.gestational_age_days
            if latest_checkup
            else _estimate_ga_days_from_edd(profile.edd)
        )
        default_date = (
            latest_checkup.checkup_date.isoformat()
            if latest_checkup and latest_checkup.checkup_date
            else None
        )

        best_severity: Optional[str] = None
        best_source: str = "trajectory"
        best_detail: str = ""
        best_detail_en: str = ""
        best_ga_days: int = default_ga_days
        best_date: Optional[str] = default_date

        # 1. Check persisted RACA-Net + Rule Engine AnalysisResult
        if latest_analysis and latest_analysis.warning_level in ("red", "yellow"):
            best_severity = latest_analysis.warning_level
            best_source = "analysis"
            summary_text = (latest_analysis.explanation_doctor or "").strip()
            if len(summary_text) > 100:
                summary_text = summary_text[:97] + "..."
            best_detail = summary_text or (
                "Cảnh báo Đỏ từ phân tích AI/Rule"
                if best_severity == "red"
                else "Cảnh báo Vàng từ phân tích AI/Rule"
            )
            best_detail_en = summary_text or (
                "Red Flag from AI/Rule analysis"
                if best_severity == "red"
                else "Yellow Flag from AI/Rule analysis"
            )
            if latest_analysis.analyzed_at:
                best_date = latest_analysis.analyzed_at.date().isoformat()

        # 2. Check EFW trajectory (handles >20 percentile drop & LMS thresholds)
        try:
            _, trajectory = get_pregnancy_trajectory(
                db=db,
                pregnancy_profile_id=profile.id,
                metric="efw",
                standard="intergrowth_21st",
            )
            if trajectory.measurements:
                latest_point = trajectory.measurements[-1]
                traj_severity: Optional[str] = None
                if (
                    trajectory.summary.has_trajectory_drop_alert
                    or latest_point.warning_level == "red"
                ):
                    traj_severity = "red"
                elif latest_point.warning_level == "yellow":
                    traj_severity = "yellow"

                if traj_severity and (
                    best_severity is None
                    or (best_severity == "yellow" and traj_severity == "red")
                ):
                    best_severity = traj_severity
                    best_source = "trajectory"
                    best_ga_days = latest_point.ga_days
                    if latest_point.checkup_date:
                        best_date = latest_point.checkup_date.isoformat()
                    if trajectory.summary.has_trajectory_drop_alert:
                        best_detail = "Tụt >20 bách phân vị EFW"
                        best_detail_en = "EFW trajectory drop >20 %ile"
                    elif traj_severity == "red":
                        best_detail = "Cảnh báo Đỏ chỉ số EFW"
                        best_detail_en = "EFW Red Flag alert"
                    else:
                        best_detail = "Chỉ số EFW vùng theo dõi (Vàng)"
                        best_detail_en = "EFW borderline (Yellow Flag)"
        except Exception:
            # Never fail whole dashboard if one profile lacks LMS reference
            pass

        # 3. Check latest checkup blood pressure status
        if latest_checkup:
            bp_status = evaluate_blood_pressure(
                latest_checkup.blood_pressure_systolic,
                latest_checkup.blood_pressure_diastolic,
            )
            bp_severity: Optional[str] = None
            if bp_status in ("crisis", "stage1_hypertension"):
                bp_severity = "red"
            elif bp_status == "elevated":
                bp_severity = "yellow"

            if bp_severity and (
                best_severity is None
                or (best_severity == "yellow" and bp_severity == "red")
            ):
                best_severity = bp_severity
                best_source = "vitals"
                best_ga_days = latest_checkup.gestational_age_days
                best_date = (
                    latest_checkup.checkup_date.isoformat()
                    if latest_checkup.checkup_date
                    else best_date
                )
                if bp_severity == "red":
                    best_detail = "Cảnh báo tăng huyết áp"
                    best_detail_en = "Hypertension alert"
                else:
                    best_detail = "Huyết áp tăng nhẹ"
                    best_detail_en = "Elevated blood pressure"

        if best_severity in ("red", "yellow"):
            alerts.append(
                DashboardAbnormalAlertItem(
                    pregnancy_profile_id=profile.id,
                    patient_name=patient_name,
                    ga_days=best_ga_days,
                    gestational_age_formatted=_format_ga_from_days(best_ga_days),
                    severity=best_severity,
                    source=best_source,  # type: ignore[arg-type]
                    detail=best_detail,
                    detail_en=best_detail_en,
                    alert_date=best_date,
                )
            )

    alerts.sort(
        key=lambda a: (0 if a.severity == "red" else 1, a.alert_date or ""),
        reverse=False,
    )
    # Sort red first, then most recent alert_date descending within each severity
    alerts.sort(
        key=lambda a: (
            0 if a.severity == "red" else 1,
            -(int(a.alert_date.replace("-", "")) if a.alert_date else 0),
        )
    )

    red_alerts_count = sum(1 for a in alerts if a.severity == "red")
    yellow_alerts_count = sum(1 for a in alerts if a.severity == "yellow")

    return DashboardSummaryData(
        kpis=DashboardKpiSummary(
            active_pregnancies_count=active_pregnancies_count,
            total_pregnancies_count=total_pregnancies_count,
            red_alerts_count=red_alerts_count,
            yellow_alerts_count=yellow_alerts_count,
            total_alerts_count=red_alerts_count + yellow_alerts_count,
            pending_ocr_count=pending_ocr_count,
            verified_ocr_count=verified_ocr_count,
        ),
        abnormal_alerts=alerts[:alerts_limit],
        pending_ocr_queue=pending_ocr_queue,
    )
