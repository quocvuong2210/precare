from typing import List, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core import security
from app.models.audit_log import AuditLog
from app.models.pregnancy_profile import PregnancyProfile
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.schemas.admin import (
    AdminAssignDoctorResponse,
    AdminAuditLogItem,
    AdminDoctorCreateRequest,
    AdminUserItem,
)


def _to_admin_user_item(user: User) -> AdminUserItem:
    return AdminUserItem(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone_number=user.phone_number,
        role=user.role,
        is_active=bool(user.is_active),
        created_at=user.created_at,
    )


def list_users(
    db: Session,
    role: Optional[str] = None,
    is_active: Optional[bool] = None,
    search: Optional[str] = None,
) -> List[AdminUserItem]:
    query = db.query(User)
    if role:
        query = query.filter(User.role == role)
    if is_active is not None:
        query = query.filter(User.is_active.is_(is_active))
    if search:
        pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
                User.phone_number.ilike(pattern),
            )
        )
    users = query.order_by(User.created_at.desc()).all()
    return [_to_admin_user_item(u) for u in users]


def list_active_doctors(db: Session) -> List[AdminUserItem]:
    doctors = (
        db.query(User)
        .filter(User.role == "doctor", User.is_active.is_(True))
        .order_by(User.full_name.asc())
        .all()
    )
    return [_to_admin_user_item(d) for d in doctors]


def create_doctor_account(db: Session, payload: AdminDoctorCreateRequest) -> AdminUserItem:
    email_clean = payload.email.lower().strip()
    existing = db.query(User).filter(User.email == email_clean).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email này đã được đăng ký trong hệ thống.",
        )

    doctor = User(
        email=email_clean,
        password_hash=security.get_password_hash(payload.password),
        full_name=payload.full_name.strip(),
        phone_number=payload.phone_number.strip() if payload.phone_number else None,
        role="doctor",
        is_active=True,
    )
    db.add(doctor)
    db.commit()
    db.refresh(doctor)
    return _to_admin_user_item(doctor)


def update_user_status(
    db: Session,
    target_user_id: UUID,
    is_active: bool,
    actor_user_id: UUID,
) -> AdminUserItem:
    user = db.query(User).filter(User.id == target_user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy tài khoản.",
        )
    if user.id == actor_user_id or user.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể thay đổi trạng thái khóa của tài khoản Quản trị viên.",
        )

    user.is_active = is_active
    if not is_active:
        db.query(RefreshToken).filter(
            RefreshToken.user_id == user.id,
            RefreshToken.is_revoked.is_(False),
        ).update({"is_revoked": True})

    db.commit()
    db.refresh(user)
    return _to_admin_user_item(user)


def assign_doctor_to_profile(
    db: Session,
    profile_id: UUID,
    doctor_id: UUID,
) -> AdminAssignDoctorResponse:
    profile = (
        db.query(PregnancyProfile)
        .filter(PregnancyProfile.id == profile_id, PregnancyProfile.is_deleted.is_(False))
        .first()
    )
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy hồ sơ thai kỳ.",
        )

    doctor = (
        db.query(User)
        .filter(User.id == doctor_id, User.role == "doctor", User.is_active.is_(True))
        .first()
    )
    if not doctor:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bác sĩ được chọn không tồn tại hoặc đang bị khóa.",
        )

    profile.primary_doctor_id = doctor.id
    db.commit()
    db.refresh(profile)

    return AdminAssignDoctorResponse(
        profile_id=profile.id,
        primary_doctor_id=doctor.id,
        primary_doctor_name=doctor.full_name,
        updated_at=profile.updated_at,
    )


def list_audit_logs(
    db: Session,
    action: Optional[str] = None,
    limit: int = 100,
) -> List[AdminAuditLogItem]:
    query = db.query(AuditLog, User.role).outerjoin(User, AuditLog.user_id == User.id)
    if action:
        query = query.filter(AuditLog.action == action.strip())

    rows = query.order_by(AuditLog.accessed_at.desc()).limit(limit).all()
    return [
        AdminAuditLogItem(
            id=audit.id,
            user_id=audit.user_id,
            actor_role=actor_role,
            action=audit.action,
            target_table=audit.target_table,
            target_id=audit.target_id,
            ip_address=audit.ip_address,
            accessed_at=audit.accessed_at,
        )
        for audit, actor_role in rows
    ]
