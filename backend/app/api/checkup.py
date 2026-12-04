import logging
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, RoleChecker
from app.core.audit import log_audit_event
from app.services.clinical_rule_engine import evaluate_and_save_biometric_rules
from app.services.notification_service import create_notification
from app.models.user import User
from app.models.pregnancy_profile import PregnancyProfile
from app.models.checkup import Checkup
from app.models.biometric_data import BiometricData
from app.services.checkup_service import (
    evaluate_blood_pressure,
    get_checkup_file_for_submission,
    get_checkup_profile,
    get_patient_checkup_doctor,
    stage_checkup,
)
from app.schemas.checkup import (
    CreateCheckupRequest,
    CheckupResponse,
    CheckupHistoryResponse,
    CheckupDetailData,
    DoctorSummary,
    GestationalAgeInfo,
    MaternalVitalsResponse,
    BiometricDataResponse
)

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/pregnancy-profile/{pregnancy_profile_id}", response_model=CheckupHistoryResponse)
def list_profile_checkups(
    pregnancy_profile_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "admin", "pregnant_woman"])),
):
    """Lấy lịch sử khám chưa bị xóa của một hồ sơ thai kỳ để hiển thị trên timeline. 
       API Timeline hiện cho phép role (doctor|admin|pregnant_woman) đã đăng nhập truy cập.
       Thai phụ chỉ xem được hồ sơ của chính mình
       Bác sĩ và quản trị viên có thể xem hồ sơ theo quyền của họ.
    """
    profile = db.query(PregnancyProfile).filter(
        PregnancyProfile.id == pregnancy_profile_id,
        PregnancyProfile.is_deleted == False,
    ).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ thai kỳ.")

    if current_user.role == "pregnant_woman" and profile.patient_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Bạn không có quyền xem hồ sơ này.")

    checkups = db.query(Checkup).filter(
        Checkup.pregnancy_profile_id == profile.id,
        Checkup.is_deleted == False,
    ).order_by(Checkup.checkup_date.asc(), Checkup.created_at.asc()).all()

    items = []
    for checkup in checkups:
        ga_days = checkup.gestational_age_days
        ga_weeks, ga_remaining_days = divmod(ga_days, 7)
        trimester = 1 if ga_days <= 97 else 2 if ga_days <= 195 else 3
        ga_info = GestationalAgeInfo(
            days=ga_days,
            weeks=ga_weeks,
            remaining_days=ga_remaining_days,
            formatted=f"{ga_weeks}w{ga_remaining_days}d",
            trimester=trimester,
        )
        biometric = checkup.biometrics
        if biometric and biometric.is_deleted:
            biometric = None

        bp_status = evaluate_blood_pressure(
            checkup.blood_pressure_systolic,
            checkup.blood_pressure_diastolic,
        )
        items.append(CheckupDetailData(
            id=checkup.id,
            pregnancy_profile_id=checkup.pregnancy_profile_id,
            doctor=DoctorSummary(id=checkup.doctor.id, full_name=checkup.doctor.full_name),
            checkup_date=checkup.checkup_date,
            gestational_age=ga_info,
            vitals=MaternalVitalsResponse(
                weight_kg=float(checkup.weight_kg) if checkup.weight_kg is not None else None,
                blood_pressure_systolic=checkup.blood_pressure_systolic,
                blood_pressure_diastolic=checkup.blood_pressure_diastolic,
                blood_pressure_status=bp_status,
            ),
            notes=checkup.notes,
            biometric_data=BiometricDataResponse(
                id=biometric.id,
                bpd=float(biometric.bpd) if biometric.bpd is not None else None,
                hc=float(biometric.hc) if biometric.hc is not None else None,
                ac=float(biometric.ac) if biometric.ac is not None else None,
                fl=float(biometric.fl) if biometric.fl is not None else None,
                efw=float(biometric.efw) if biometric.efw is not None else None,
                status=biometric.status,
            ) if biometric else None,
            created_at=checkup.created_at,
        ))

    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="VIEW_CHECKUP_HISTORY",
        target_table="pregnancy_profiles",
        target_id=profile.id,
        request=request,
    )
    return CheckupHistoryResponse(data=items)


@router.post("", response_model=CheckupResponse, status_code=status.HTTP_201_CREATED)
def create_checkup(
    payload: CreateCheckupRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman"])),
):
    profile = get_checkup_profile(db, payload.pregnancy_profile_id, current_user)
    uploaded_file = None
    if payload.uploaded_file_id is not None:
        uploaded_file = get_checkup_file_for_submission(db, payload.uploaded_file_id, profile.id)

    is_doctor = current_user.role == "doctor"
    doctor_id = current_user.id if is_doctor else get_patient_checkup_doctor(db, profile)
    checkup = stage_checkup(
        db,
        profile,
        payload,
        doctor_id,
        verifier_id=current_user.id if is_doctor else None,
        uploaded_file=uploaded_file,
    )

    days = checkup.gestational_age_days
    weeks, remaining_days = divmod(days, 7)
    bio = checkup.biometrics

    if is_doctor and bio is not None:
        try:
            evaluate_and_save_biometric_rules(
                db=db,
                biometric_data_id=bio.id,
                skip_if_exists=True,
            )
        except Exception as exc:
            logger.warning(
                "Auto clinical rule evaluation skipped for biometric_data_id=%s: %s",
                bio.id,
                exc,
            )
    response = CheckupResponse(
        data=CheckupDetailData(
            id=checkup.id,
            pregnancy_profile_id=profile.id,
            doctor=DoctorSummary(id=checkup.doctor.id, full_name=checkup.doctor.full_name),
            checkup_date=checkup.checkup_date,
            gestational_age=GestationalAgeInfo(
                days=days,
                weeks=weeks,
                remaining_days=remaining_days,
                formatted=f"{weeks}w{remaining_days}d",
                trimester=1 if days <= 97 else 2 if days <= 195 else 3,
            ),
            vitals=MaternalVitalsResponse(
                weight_kg=checkup.weight_kg,
                blood_pressure_systolic=checkup.blood_pressure_systolic,
                blood_pressure_diastolic=checkup.blood_pressure_diastolic,
                blood_pressure_status=evaluate_blood_pressure(
                    checkup.blood_pressure_systolic, checkup.blood_pressure_diastolic
                ),
            ),
            notes=checkup.notes,
            biometric_data=BiometricDataResponse(
                id=bio.id, bpd=bio.bpd, hc=bio.hc, ac=bio.ac, fl=bio.fl, efw=bio.efw, status=bio.status
            ) if bio else None,
            created_at=checkup.created_at,
        ),
        message=(
            "Ghi nhận lần khám thành công" if is_doctor
            else "Đã gửi kết quả khám thành công. Dữ liệu đang chờ bác sĩ xác nhận."
        ),
    )

    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="CREATE_CHECKUP" if is_doctor else "SUBMIT_MANUAL_CHECKUP",
        target_table="checkups",
        target_id=checkup.id,
        request=request,
    )

    create_notification(
        db=db,
        user_id=current_user.id,
        title="Ghi nhận lần khám thai mới",
        content=f"Đã lưu kết quả khám thai {checkup.id} cho hồ sơ {checkup.pregnancy_profile_id}.",
        notification_type="checkup_reminder",
        commit=True,
    )
    return response
