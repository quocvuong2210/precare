from datetime import date
from decimal import Decimal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, RoleChecker
from app.core.audit import log_audit_event
from app.models.user import User
from app.models.pregnancy_profile import PregnancyProfile
from app.models.checkup import Checkup
from app.models.biometric_data import BiometricData
from app.services.checkup_service import (
    evaluate_blood_pressure,
    gestational_age_days,
    get_checkup_profile,
    get_patient_checkup_doctor,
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


def calculate_gestational_age_from_edd(edd: date, checkup_date: date) -> GestationalAgeInfo:
    """
    Tự động nội suy tuổi thai gt từ EDD theo chuẩn lâm sàng ACOG:
    gt = 280 - (EDD - checkup_date) (ngày)
    """
    gt_days = gestational_age_days(edd, checkup_date)
    weeks = gt_days // 7
    remaining_days = gt_days % 7
    formatted = f"{weeks}w{remaining_days}d"

    if gt_days <= 97:
        trimester = 1
    elif gt_days <= 195:
        trimester = 2
    else:
        trimester = 3

    return GestationalAgeInfo(
        days=gt_days,
        weeks=weeks,
        remaining_days=remaining_days,
        formatted=formatted,
        trimester=trimester
    )


@router.post("", response_model=CheckupResponse, status_code=status.HTTP_201_CREATED)
def create_checkup(
    payload: CreateCheckupRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman"]))
):
    """
    Ghi nhận một lần khám thai mới (Visit) kèm các chỉ số sinh hiệu và sinh trắc học siêu âm.
    - Bác sĩ (Role: doctor): Ghi nhận lượt khám chính thức (status = 'verified').
    - Thai phụ (Role: pregnant_woman): Gửi kết quả nhập tay tự khai báo (status = 'pending_verification').
    Tuổi thai gt được tính tự động từ EDD của thai kỳ theo chuẩn lâm sàng ACOG.
    """
    profile = get_checkup_profile(db, payload.pregnancy_profile_id, current_user)

    # 2. Xác định bác sĩ phụ trách (doctor_id) & trạng thái sinh trắc học
    if current_user.role == "doctor":
        assigned_doctor_id = current_user.id
        bio_status = "verified"
        bio_verified_by = current_user.id
        action_name = "CREATE_CHECKUP"
        success_message = "Ghi nhận lần khám thành công"
    else:
        assigned_doctor_id = get_patient_checkup_doctor(db, profile)
        bio_status = "pending_verification"
        bio_verified_by = None
        action_name = "SUBMIT_MANUAL_CHECKUP"
        success_message = "Đã gửi kết quả khám thành công. Dữ liệu đang chờ bác sĩ xác nhận."

    # 3. Tự động tính tuổi thai gt
    ga_info = calculate_gestational_age_from_edd(profile.edd, payload.checkup_date)

    # 4. Tạo bản ghi checkup
    new_checkup = Checkup(
        pregnancy_profile_id=profile.id,
        doctor_id=assigned_doctor_id,
        checkup_date=payload.checkup_date,
        gestational_age_days=ga_info.days,
        weight_kg=Decimal(str(payload.weight_kg)) if payload.weight_kg is not None else None,
        blood_pressure_systolic=payload.blood_pressure_systolic,
        blood_pressure_diastolic=payload.blood_pressure_diastolic,
        notes=payload.notes
    )
    db.add(new_checkup)
    db.flush()  # Sinh ID cho checkup
    # 5. Lưu chỉ số sinh trắc học (nếu có)
    bio_response = None
    if payload.biometrics:
        b = payload.biometrics
        bio = BiometricData(
            pregnancy_profile_id=profile.id,
            checkup_id=new_checkup.id,
            gestational_age_days=ga_info.days,
            bpd=Decimal(str(b.bpd)) if b.bpd is not None else None,
            hc=Decimal(str(b.hc)) if b.hc is not None else None,
            ac=Decimal(str(b.ac)) if b.ac is not None else None,
            fl=Decimal(str(b.fl)) if b.fl is not None else None,
            efw=Decimal(str(b.efw)) if b.efw is not None else None,
            status=bio_status,
            verified_by=bio_verified_by
        )
        db.add(bio)
        db.flush()

        bio_response = BiometricDataResponse(
            id=bio.id,
            bpd=float(bio.bpd) if bio.bpd else None,
            hc=float(bio.hc) if bio.hc else None,
            ac=float(bio.ac) if bio.ac else None,
            fl=float(bio.fl) if bio.fl else None,
            efw=float(bio.efw) if bio.efw else None,
            status=bio.status
        )

    db.commit()
    db.refresh(new_checkup)

    # 6. Ghi vết kiểm toán (Audit Trail)
    log_audit_event(
        db=db,
        user_id=current_user.id,
        action=action_name,
        target_table="checkups",
        target_id=new_checkup.id,
        request=request
    )

    bp_status = evaluate_blood_pressure(new_checkup.blood_pressure_systolic, new_checkup.blood_pressure_diastolic)

    doctor_info = DoctorSummary(
        id=new_checkup.doctor.id,
        full_name=new_checkup.doctor.full_name
    ) if new_checkup.doctor else DoctorSummary(
        id=current_user.id,
        full_name=current_user.full_name
    )

    return CheckupResponse(
        success=True,
        data=CheckupDetailData(
            id=new_checkup.id,
            pregnancy_profile_id=new_checkup.pregnancy_profile_id,
            doctor=doctor_info,
            checkup_date=new_checkup.checkup_date,
            gestational_age=ga_info,
            vitals=MaternalVitalsResponse(
                weight_kg=float(new_checkup.weight_kg) if new_checkup.weight_kg else None,
                blood_pressure_systolic=new_checkup.blood_pressure_systolic,
                blood_pressure_diastolic=new_checkup.blood_pressure_diastolic,
                blood_pressure_status=bp_status
            ),
            notes=new_checkup.notes,
            biometric_data=bio_response,
            created_at=new_checkup.created_at
        ),
        message=success_message
    )
