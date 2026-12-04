from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import RoleChecker, get_db
from app.core.audit import log_audit_event
from app.models.user import User
from app.schemas.admin import (
    AdminAssignDoctorRequest,
    AdminAssignDoctorResponse,
    AdminAuditLogItem,
    AdminDoctorCreateRequest,
    AdminUserItem,
    AdminUserStatusUpdateRequest,
)
from app.services import admin_service

router = APIRouter()


@router.get("/users", response_model=List[AdminUserItem])
def get_admin_users(
    role: Optional[str] = Query(None, pattern="^(doctor|pregnant_woman|admin)$"),
    is_active: Optional[bool] = Query(None),
    search: Optional[str] = Query(None, max_length=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    return admin_service.list_users(db=db, role=role, is_active=is_active, search=search)


@router.get("/doctors", response_model=List[AdminUserItem])
def get_admin_doctors(
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    return admin_service.list_active_doctors(db=db)


@router.post("/doctors", response_model=AdminUserItem, status_code=status.HTTP_201_CREATED)
def create_admin_doctor(
    request: Request,
    payload: AdminDoctorCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    created = admin_service.create_doctor_account(db=db, payload=payload)
    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="ADMIN_CREATE_DOCTOR",
        target_table="users",
        target_id=created.id,
        request=request,
    )
    return created


@router.patch("/users/{user_id}/status", response_model=AdminUserItem)
def update_admin_user_status(
    user_id: UUID,
    request: Request,
    payload: AdminUserStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    updated = admin_service.update_user_status(
        db=db,
        target_user_id=user_id,
        is_active=payload.is_active,
        actor_user_id=current_user.id,
    )
    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="ADMIN_UPDATE_USER_STATUS",
        target_table="users",
        target_id=updated.id,
        request=request,
    )
    return updated


@router.patch("/pregnancy-profiles/{profile_id}/assign-doctor", response_model=AdminAssignDoctorResponse)
def assign_admin_doctor(
    profile_id: UUID,
    request: Request,
    payload: AdminAssignDoctorRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    result = admin_service.assign_doctor_to_profile(
        db=db,
        profile_id=profile_id,
        doctor_id=payload.doctor_id,
    )
    log_audit_event(
        db=db,
        user_id=current_user.id,
        action="ADMIN_ASSIGN_DOCTOR",
        target_table="pregnancy_profiles",
        target_id=profile_id,
        request=request,
    )
    return result


@router.get("/audit-logs", response_model=List[AdminAuditLogItem])
def get_admin_audit_logs(
    action: Optional[str] = Query(None, max_length=50),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker(["admin"])),
):
    return admin_service.list_audit_logs(db=db, action=action, limit=limit)
