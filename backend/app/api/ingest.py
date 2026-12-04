# backend/app/api/ingest.py

import asyncio

import json

import uuid

from datetime import datetime

from typing import Literal, Optional, List

import redis

from celery.result import AsyncResult

from fastapi import (

    APIRouter, Depends, HTTPException, UploadFile, File, Form, Request, status, Query

)

from sqlalchemy.orm import Session



from app.api.deps import get_db, RoleChecker

from app.core.config import settings

from app.core.audit import log_audit_event

from app.services.notification_service import create_notification

from app.models.user import User

from app.models.pregnancy_profile import PregnancyProfile

from app.models.ocr_correction_log import OcrCorrectionLog

from app.models.uploaded_file import UploadedFile

import logging
from app.models.biometric_data import BiometricData
from app.services.checkup_service import get_profile_checkup
from app.services.clinical_rule_engine import evaluate_and_save_biometric_rules

from app.services.ingest_service import (

    get_batch_files,

    get_ingest_file,

    get_ingest_profile,

    get_task_file,

)

from app.services.storage_service import storage_service

from app.workers.celery_app import celery_app

from app.workers.tasks import process_ocr_task

from app.schemas.ingest import (

    UploadSingleResponse,

    BatchUploadResponse,

    BatchUploadItem,

    TaskStatusResponse,

    TaskStatusResponseData,

    BatchStatusResponse,

    BatchStatusResponseData,

    BatchStatusItem,

    FileDetailResponse,

    FileDetailResponseData,

    UploaderInfo,

    FileListResponse,

    FileListResponseData,

    UploadedFileSummary,

    PaginationMetadata,

    CommonMessageResponse,

    WorklistQueueItem,

    WorklistQueueResponse,

    WorklistQueueResponseData,

    VerifyFileRequest

)



router = APIRouter()



# Kết nối Redis dùng lưu bộ đệm Batch Polling

redis_client = redis.from_url(settings.REDIS_URL, decode_responses=True)



ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/jpg"]

MAX_FILE_SIZE = 20 * 1024 * 1024  # 20 Megabytes





def _validate_profile_access(profile: PregnancyProfile, current_user: User):

    """Xác thực người dùng có quyền thao tác với hồ sơ thai kỳ hay không"""

    if profile.is_deleted or profile.status == "terminated":

        raise HTTPException(

            status_code=status.HTTP_404_NOT_FOUND,

            detail="Hồ sơ thai kỳ không tồn tại hoặc đã kết thúc/xóa."

        )

    if current_user.role == "pregnant_woman" and profile.patient_id != current_user.id:

        raise HTTPException(

            status_code=status.HTTP_403_FORBIDDEN,

            detail="Bạn không có quyền tải lên hoặc thao tác trên hồ sơ thai kỳ này."

        )





# 1. POST /api/v1/ingest/upload: Tải lên đơn lẻ phiếu khám

@router.post(

    "/upload",

    response_model=UploadSingleResponse,

    status_code=status.HTTP_202_ACCEPTED,

    summary="Tải lên đơn lẻ phiếu khám cận lâm sàng & sinh task Celery"

)

async def upload_document(

    request: Request,

    file: UploadFile = File(...),

    pregnancy_profile_id: uuid.UUID = Form(...),

    checkup_id: Optional[uuid.UUID] = Form(None),

    document_type: str = Form("ultrasound_report"),

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    # Validate MIME type

    if file.content_type not in ALLOWED_MIME_TYPES:

        raise HTTPException(

            status_code=status.HTTP_400_BAD_REQUEST,

            detail="Định dạng file không hợp lệ. Hệ thống chỉ chấp nhận PDF, JPEG hoặc PNG."

        )



    file_bytes = await file.read()

    file_size = len(file_bytes)



    # Validate Dung lượng <= 20MB

    if file_size > MAX_FILE_SIZE:

        raise HTTPException(

            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,

            detail="Dung lượng file vượt quá giới hạn tối đa cho phép (20MB)."

        )



    profile = db.query(PregnancyProfile).filter(PregnancyProfile.id == pregnancy_profile_id).first()

    if not profile:

        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ thai kỳ.")



    _validate_profile_access(profile, current_user)

    if checkup_id is not None:

        get_profile_checkup(db, checkup_id, profile.id)



    file_uuid = uuid.uuid4()

    

    # Lưu file gốc vào Object Storage (MinIO/S3) không block event loop

    storage_key = await asyncio.to_thread(

        storage_service.upload_raw_file,

        file_bytes=file_bytes,

        patient_id=profile.patient_id,

        pregnancy_profile_id=profile.id,

        file_uuid=file_uuid,

        original_filename=file.filename,

        content_type=file.content_type

    )



    # Tạo bản ghi uploaded_files với status='pending'

    uploaded_file = UploadedFile(

        id=file_uuid,

        pregnancy_profile_id=profile.id,

        checkup_id=checkup_id,

        file_url=storage_key,

        file_type=file.content_type,

        file_name=file.filename,

        file_size_bytes=file_size,

        document_type=document_type,

        status="pending",

        uploaded_by=current_user.id

    )

    db.add(uploaded_file)

    db.commit()

    db.refresh(uploaded_file)



    # Sinh Task Celery đưa vào Redis Broker

    task = process_ocr_task.delay(str(uploaded_file.id))

    uploaded_file.celery_task_id = task.id

    db.commit()



    # Ghi nhận Audit Log

    log_audit_event(

        db=db,

        user_id=current_user.id,

        action="UPLOAD_PARACLINICAL_DOCUMENT",

        target_table="uploaded_files",

        target_id=uploaded_file.id,

        request=request

    )



    return {

        "success": True,

        "data": {

            "file_id": uploaded_file.id,

            "task_id": task.id,

            "pregnancy_profile_id": uploaded_file.pregnancy_profile_id,

            "checkup_id": uploaded_file.checkup_id,

            "file_name": uploaded_file.file_name,

            "file_type": uploaded_file.file_type,

            "file_size_bytes": uploaded_file.file_size_bytes,

            "document_type": uploaded_file.document_type,

            "status": uploaded_file.status,

            "tracking_url": f"/api/v1/ingest/tasks/{task.id}/status",

            "created_at": uploaded_file.created_at

        },

        "message": "Tải tài liệu lên thành công. Tác vụ trích xuất dữ liệu đang được xử lý trong hàng đợi ngầm."

    }





# 2. POST /api/v1/ingest/upload-batch: Tải lên hàng loạt nhiều phiếu khám

@router.post(

    "/upload-batch",

    response_model=BatchUploadResponse,

    status_code=status.HTTP_202_ACCEPTED,

    summary="Tải lên hàng loạt nhiều phiếu khám (Batch Upload)"

)

async def upload_documents_batch(

    request: Request,

    files: List[UploadFile] = File(...),

    pregnancy_profile_id: uuid.UUID = Form(...),

    checkup_id: Optional[uuid.UUID] = Form(None),

    document_type: str = Form("ultrasound_report"),

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    if len(files) == 0:

        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Vui lòng chọn ít nhất 1 file.")

    if len(files) > 10:

        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Mỗi đợt tải lên tối đa 10 files.")



    profile = db.query(PregnancyProfile).filter(PregnancyProfile.id == pregnancy_profile_id).first()

    if not profile:

        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ thai kỳ.")



    _validate_profile_access(profile, current_user)

    if checkup_id is not None:

        get_profile_checkup(db, checkup_id, profile.id)



    batch_id = uuid.uuid4()

    items: List[BatchUploadItem] = []

    file_task_pairs = []



    for file in files:

        if file.content_type not in ALLOWED_MIME_TYPES:

            continue

        file_bytes = await file.read()

        file_size = len(file_bytes)

        if file_size > MAX_FILE_SIZE:

            continue



        file_uuid = uuid.uuid4()

        storage_key = await asyncio.to_thread(

            storage_service.upload_raw_file,

            file_bytes=file_bytes,

            patient_id=profile.patient_id,

            pregnancy_profile_id=profile.id,

            file_uuid=file_uuid,

            original_filename=file.filename,

            content_type=file.content_type

        )



        uploaded_file = UploadedFile(

            id=file_uuid,

            pregnancy_profile_id=profile.id,

            checkup_id=checkup_id,

            file_url=storage_key,

            file_type=file.content_type,

            file_name=file.filename,

            file_size_bytes=file_size,

            document_type=document_type,

            status="pending",

            uploaded_by=current_user.id

        )

        db.add(uploaded_file)

        db.commit()

        db.refresh(uploaded_file)



        task = process_ocr_task.delay(str(uploaded_file.id))

        uploaded_file.celery_task_id = task.id

        db.commit()



        items.append(BatchUploadItem(

            file_id=uploaded_file.id,

            task_id=task.id,

            file_name=uploaded_file.file_name,

            file_size_bytes=uploaded_file.file_size_bytes,

            status=uploaded_file.status

        ))

        file_task_pairs.append({

            "file_id": str(uploaded_file.id),

            "task_id": task.id

        })



    # Cache thông tin batch vào Redis (hết hạn sau 24h) phục vụ Polling

    redis_client.setex(

        f"batch_upload:{batch_id}",

        86400,

        json.dumps({"profile_id": str(profile.id), "items": file_task_pairs}),

    )



    return {

        "success": True,

        "data": {

            "batch_id": batch_id,

            "total_files": len(files),

            "successful_enqueued": len(items),

            "failed_enqueued": len(files) - len(items),

            "tracking_url": f"/api/v1/ingest/batches/{batch_id}/status",

            "items": items

        },

        "message": f"Đã tiếp nhận {len(items)}/{len(files)} tài liệu vào hàng đợi xử lý trích xuất ngầm."

    }





# 3. GET /api/v1/ingest/tasks/{task_id}/status: Polling tiến trình task đơn lẻ

@router.get(

    "/tasks/{task_id}/status",

    response_model=TaskStatusResponse,

    summary="Polling tiến trình tác vụ Celery đơn lẻ"

)

@router.get(

    "/task-status/{task_id}",

    response_model=TaskStatusResponse,

    summary="Alias polling tiến trình tác vụ Celery đơn lẻ"

)

def get_task_status(

    task_id: str,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"])),

):

    uploaded_file = get_task_file(db, task_id, current_user)



    state = "PENDING"

    info = {}

    try:

        task_res = AsyncResult(task_id, app=celery_app)

        state = task_res.state

        if isinstance(task_res.info, dict):

            info = task_res.info

    except Exception:

        # Fallback an toàn theo trạng thái lưu trong cơ sở dữ liệu nếu backend không sẵn sàng

        if uploaded_file.status in ("extracted", "verified"):

            state = "SUCCESS"

        elif uploaded_file.status == "failed":

            state = "FAILURE"

        elif uploaded_file.status == "processing":

            state = "PROCESSING"



    progress_percentage = 0

    current_stage = "queued"

    stage_message = "Đang chờ worker tiếp nhận..."

    est_seconds = 10

    verification_url = None

    error_code = None

    can_retry = False



    if state == "PENDING":

        progress_percentage = 15

        current_stage = "queued"

        stage_message = "Tài liệu đang nằm trong hàng đợi Redis..."

    elif state == "PROCESSING" or state == "STARTED":

        progress_percentage = info.get("progress_percentage", 50)

        current_stage = info.get("current_stage", "extracting_ocr_layout")

        stage_message = info.get("stage_message", "Đang phân tích bảng biểu và nhận dạng chỉ số...")

        est_seconds = info.get("estimated_seconds_remaining", 5)

    elif state == "SUCCESS":

        # Chống race condition: chỉ báo SUCCESS khi DB đã commit xong ocr_raw_payload

        if uploaded_file and uploaded_file.status not in ("extracted", "verified"):

            state = "PROCESSING"

            progress_percentage = 95

            current_stage = "saving_results"

            stage_message = "Đang lưu kết quả trích xuất vào cơ sở dữ liệu..."

            est_seconds = 1

        else:

            progress_percentage = 100

            current_stage = "completed"

            stage_message = "Trích xuất hoàn tất! Sẵn sàng cho bác sĩ đối chiếu và xác nhận."

            if uploaded_file:

                verification_url = f"/api/v1/verification/queue/{uploaded_file.id}"

    elif state in ["FAILURE", "REVOKED"]:

        progress_percentage = 100

        current_stage = "failed"

        stage_message = uploaded_file.error_message or "Xử lý thất bại. Ảnh chụp quá mờ hoặc lỗi hệ thống bóc tách."

        error_code = "OCR_PROCESSING_FAILED"

        can_retry = True



    return {

        "success": True,

        "data": TaskStatusResponseData(

            task_id=task_id,

            file_id=uploaded_file.id,

            state=state,

            progress_percentage=progress_percentage,

            current_stage=current_stage,

            stage_message=stage_message,

            estimated_seconds_remaining=est_seconds if state not in ["SUCCESS", "FAILURE"] else 0,

            verification_url=verification_url,

            error_code=error_code,

            can_retry=can_retry

        )

    }





# 4. GET /api/v1/ingest/batches/{batch_id}/status: Polling tiến trình toàn bộ đợt tải

@router.get(

    "/batches/{batch_id}/status",

    response_model=BatchStatusResponse,

    summary="Polling tiến trình tổng hợp của đợt tải hàng loạt"

)

def get_batch_status(

    batch_id: uuid.UUID,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"])),

):

    cached_data = redis_client.get(f"batch_upload:{batch_id}")

    if not cached_data:

        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mã đợt tải lên không tồn tại hoặc đã hết hạn.")



    batch = json.loads(cached_data)

    if isinstance(batch, dict):

        get_ingest_profile(db, uuid.UUID(batch["profile_id"]), current_user)

        file_task_pairs = batch["items"]

    else:

        file_task_pairs = batch

    uploads = get_batch_files(db, [uuid.UUID(item["file_id"]) for item in file_task_pairs], current_user)

    total_files = len(file_task_pairs)

    completed_files = 0

    failed_files = 0

    total_progress = 0

    files_result: List[BatchStatusItem] = []



    for item in file_task_pairs:

        t_id = item["task_id"]

        f_id = uuid.UUID(item["file_id"])

        db_file = uploads.get(f_id)

        if db_file is None:

            failed_files += 1

            total_progress += 100

            continue



        prog = 0

        state = "PENDING"

        info = {}

        try:

            task_res = AsyncResult(t_id, app=celery_app)

            state = task_res.state

            if isinstance(task_res.info, dict):

                info = task_res.info

        except Exception:

            if db_file.status in ("extracted", "verified"):

                state = "SUCCESS"

            elif db_file.status == "failed":

                state = "FAILURE"

            elif db_file.status == "processing":

                state = "PROCESSING"



        v_url = None



        if state == "SUCCESS":

            if db_file and db_file.status not in ("extracted", "verified"):

                state = "PROCESSING"

                prog = 95

            else:

                prog = 100

                completed_files += 1

                v_url = f"/api/v1/verification/queue/{f_id}"

        elif state in ["FAILURE", "REVOKED"]:

            prog = 100

            failed_files += 1

        elif state == "PROCESSING":

            prog = info.get("progress_percentage", 50)

        else:

            prog = 20



        total_progress += prog

        files_result.append(BatchStatusItem(

            file_id=f_id,

            file_name=db_file.file_name,

            state=state,

            progress_percentage=prog,

            status=db_file.status,

            verification_url=v_url

        ))



    overall_progress = int(total_progress / total_files) if total_files > 0 else 0

    is_finished = (completed_files + failed_files) == total_files



    return {

        "success": True,

        "data": BatchStatusResponseData(

            batch_id=batch_id,

            total_files=total_files,

            completed_files=completed_files,

            failed_files=failed_files,

            overall_progress_percentage=overall_progress,

            is_all_finished=is_finished,

            files=files_result

        )

    }





# 5. GET /api/v1/ingest/files/{file_id}: Chi tiết File & Presigned View URL

@router.get(

    "/files/{file_id}",

    response_model=FileDetailResponse,

    summary="Chi tiết file & lấy Presigned URL xem trước bản gốc"

)

def get_file_detail(

    file_id: uuid.UUID,

    preview: Optional[Literal["android_emulator"]] = None,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    db_file = get_ingest_file(db, file_id, current_user)



    # Sinh Presigned URL từ MinIO (hết hạn sau 30 phút = 1800s)

    presigned_url = storage_service.generate_presigned_view_url(

        storage_key=db_file.file_url,

        expires_in_seconds=1800,

        android_emulator=preview == "android_emulator",

    )



    uploader_info = None

    if db_file.uploader:

        uploader_info = UploaderInfo(

            id=db_file.uploader.id,

            full_name=db_file.uploader.full_name,

            role=db_file.uploader.role

        )



    return {

        "success": True,

        "data": FileDetailResponseData(

            id=db_file.id,

            pregnancy_profile_id=db_file.pregnancy_profile_id,

            checkup_id=db_file.checkup_id,

            file_name=db_file.file_name,

            file_type=db_file.file_type,

            file_size_bytes=db_file.file_size_bytes,

            document_type=db_file.document_type,

            status=db_file.status,

            presigned_view_url=presigned_url,

            presigned_url_expires_in_seconds=1800,

            uploaded_by=uploader_info,

            ocr_raw_payload=db_file.ocr_raw_payload,

            created_at=db_file.created_at

        )

    }





# 6. GET /api/v1/ingest/profiles/{profile_id}/files: Danh sách tài liệu của Thai Kỳ

@router.get(

    "/profiles/{profile_id}/files",

    response_model=FileListResponse,

    summary="Danh sách tài liệu đã tải lên của hồ sơ thai kỳ"

)

def list_profile_files(

    profile_id: uuid.UUID,

    status_filter: Optional[str] = Query(None, alias="status"),

    document_type: Optional[str] = Query(None),

    page: int = Query(1, ge=1),

    page_size: int = Query(20, ge=1, le=100),

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    get_ingest_profile(db, profile_id, current_user)

    query = db.query(UploadedFile).filter(UploadedFile.pregnancy_profile_id == profile_id)

    if status_filter:

        query = query.filter(UploadedFile.status == status_filter)

    if document_type:

        query = query.filter(UploadedFile.document_type == document_type)



    total_items = query.count()

    total_pages = (total_items + page_size - 1) // page_size if total_items > 0 else 1



    records = query.order_by(UploadedFile.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()



    items = [

        UploadedFileSummary(

            id=r.id,

            checkup_id=r.checkup_id,

            file_name=r.file_name,

            document_type=r.document_type,

            file_type=r.file_type,

            file_size_bytes=r.file_size_bytes,

            status=r.status,

            uploaded_by_name=r.uploader.full_name if r.uploader else None,

            verified_by_name=r.verifier.full_name if r.verifier else None,

            verified_at=r.verified_at,

            created_at=r.created_at

        )

        for r in records

    ]



    return {

        "success": True,

        "data": FileListResponseData(

            items=items,

            pagination=PaginationMetadata(

                page=page,

                page_size=page_size,

                total_items=total_items,

                total_pages=total_pages

            )

        )

    }





# 7. DELETE /api/v1/ingest/files/{file_id}: Xóa tài liệu tải lên nhầm

@router.delete(

    "/files/{file_id}",

    response_model=CommonMessageResponse,

    summary="Xóa tài liệu tải lên nhầm (khi status là pending, failed hoặc extracted)"

)

def delete_uploaded_file(

    file_id: uuid.UUID,

    request: Request,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    db_file = get_ingest_file(db, file_id, current_user, for_update=True)

    if db_file.checkup_id is not None:

        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tài liệu đã được gắn với một lần khám.")



    if db_file.status not in ["pending", "failed", "extracted"]:

        raise HTTPException(

            status_code=status.HTTP_400_BAD_REQUEST,

            detail="Chỉ được phép xóa trực tiếp tài liệu khi ở trạng thái 'pending', 'failed' hoặc 'extracted'. Tài liệu đã xác thực phải qua luồng xóa bảo mật y tế."

        )



    # Xóa file vật lý trên MinIO

    storage_service.delete_file(db_file.file_url)



    db.delete(db_file)

    log_audit_event(

        db=db,

        user_id=current_user.id,

        action="DELETE_PARACLINICAL_DOCUMENT",

        target_table="uploaded_files",

        target_id=db_file.id,

        request=request

    )



    return {

        "success": True,

        "message": "Đã xóa tài liệu và loại bỏ khỏi hàng đợi xử lý."

    }





# 8. POST /api/v1/ingest/files/{file_id}/retry: Thử lại tác vụ trích xuất bị failed

@router.post(

    "/files/{file_id}/retry",

    response_model=CommonMessageResponse,

    status_code=status.HTTP_202_ACCEPTED,

    summary="Thử lại quá trình trích xuất nếu task Celery bị failed"

)

def retry_failed_file(

    file_id: uuid.UUID,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "pregnant_woman", "admin"]))

):

    db_file = get_ingest_file(db, file_id, current_user, for_update=True)



    if db_file.status != "failed":

        raise HTTPException(

            status_code=status.HTTP_400_BAD_REQUEST,

            detail="Chỉ có thể thử lại đối với các tài liệu có trạng thái 'failed'."

        )



    db_file.status = "pending"

    db_file.error_message = None

    db.commit()



    task = process_ocr_task.delay(str(db_file.id))

    db_file.celery_task_id = task.id

    db.commit()



    return {

        "success": True,

        "message": "Đã đưa tài liệu vào lại hàng đợi Celery để xử lý lại.",

        "data": {

            "file_id": db_file.id,

            "task_id": task.id,

            "tracking_url": f"/api/v1/ingest/tasks/{task.id}/status"

        }

    }





# 9. GET /api/v1/ingest/queue: Hàng đợi tài liệu cận lâm sàng toàn khoa (cho Web Doctor)

@router.get(

    "/queue",

    response_model=WorklistQueueResponse,

    summary="Danh sách hàng đợi tài liệu cận lâm sàng toàn khoa"

)

def list_worklist_queue(

    status_filter: Optional[str] = Query(None, alias="status"),

    document_type: Optional[str] = Query(None),

    page: int = Query(1, ge=1),

    page_size: int = Query(50, ge=1, le=100),

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "admin"]))

):

    from datetime import date as date_cls



    query = (

        db.query(UploadedFile)

        .join(PregnancyProfile, UploadedFile.pregnancy_profile_id == PregnancyProfile.id)

        .filter(PregnancyProfile.is_deleted == False)

    )

    if status_filter:

        query = query.filter(UploadedFile.status == status_filter)

    if document_type:

        query = query.filter(UploadedFile.document_type == document_type)



    total_items = query.count()

    total_pages = (total_items + page_size - 1) // page_size if total_items > 0 else 1



    records = (

        query.order_by(UploadedFile.created_at.desc())

        .offset((page - 1) * page_size)

        .limit(page_size)

        .all()

    )



    items: List[WorklistQueueItem] = []

    today = date_cls.today()

    for r in records:

        prof = r.pregnancy_profile

        patient = prof.patient if prof else None

        p_name = patient.full_name if patient else "Thai phụ"

        p_phone = getattr(patient, "phone_number", None) if patient else None



        # Tính tuổi thai tại thời điểm hiện tại từ EDD (hoặc lấy từ ocr_raw_payload)

        ga_str = None

        payload = r.ocr_raw_payload if isinstance(r.ocr_raw_payload, dict) else {}

        ext_fields = payload.get("extracted_fields", {}) if isinstance(payload, dict) else {}

        ga_days = ext_fields.get("gestational_age_days")

        if isinstance(ga_days, (int, float)) and ga_days > 0:

            w, d = int(ga_days) // 7, int(ga_days) % 7

            ga_str = f"{w} tuần {d} ngày"

        elif prof and prof.edd:

            days_left = (prof.edd - today).days

            calc_ga = 280 - days_left

            if 14 <= calc_ga <= 310:

                ga_str = f"{calc_ga // 7} tuần {calc_ga % 7} ngày"



        conf_scores = payload.get("confidence_scores", {}) if isinstance(payload, dict) else {}

        conf_vals = [float(v) for v in conf_scores.values() if isinstance(v, (int, float))]

        avg_conf = round((sum(conf_vals) / len(conf_vals)) * 100, 1) if conf_vals else None



        prim_doc = prof.primary_doctor if prof else None

        items.append(

            WorklistQueueItem(

                id=r.id,

                pregnancy_profile_id=r.pregnancy_profile_id,

                checkup_id=r.checkup_id,

                primary_doctor_id=prof.primary_doctor_id if prof else None,

                primary_doctor_name=prim_doc.full_name if prim_doc else None,

                patient_name=p_name,

                patient_phone=p_phone,

                gestational_age_formatted=ga_str,

                document_type=r.document_type,

                file_name=r.file_name,

                file_type=r.file_type,

                file_size_bytes=r.file_size_bytes,

                status=r.status,

                extraction_method=payload.get("extraction_method") if isinstance(payload, dict) else None,

                ocr_confidence=avg_conf,

                uploaded_by_name=r.uploader.full_name if r.uploader else None,

                verified_by_name=r.verifier.full_name if r.verifier else None,

                verified_at=r.verified_at,

                created_at=r.created_at,

            )

        )



    return {

        "success": True,

        "data": WorklistQueueResponseData(

            items=items,

            pagination=PaginationMetadata(

                page=page,

                page_size=page_size,

                total_items=total_items,

                total_pages=total_pages,

            ),

        ),

    }





# 10. POST /api/v1/ingest/files/{file_id}/verify: Đánh dấu tài liệu đã được bác sĩ phê duyệt

@router.post(

    "/files/{file_id}/verify",

    response_model=CommonMessageResponse,

    summary="Xác nhận tài liệu cận lâm sàng đã được bác sĩ đối chiếu và phê duyệt"

)

def verify_uploaded_file(

    file_id: uuid.UUID,

    request: Request,

    payload: Optional[VerifyFileRequest] = None,

    db: Session = Depends(get_db),

    current_user: User = Depends(RoleChecker(["doctor", "admin"]))

):

    db_file = db.query(UploadedFile).filter(UploadedFile.id == file_id).first()

    if not db_file:

        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy file.")



    db_file.status = "verified"

    db_file.verified_by = current_user.id

    db_file.verified_at = datetime.utcnow()

    if payload and payload.checkup_id:

        db_file.checkup_id = payload.checkup_id



    correction_logged = False

    if payload and payload.corrected_payload is not None:

        correction_log = OcrCorrectionLog(

            uploaded_file_id=db_file.id,

            user_id=current_user.id,

            original_payload=db_file.ocr_raw_payload or {},

            corrected_payload=payload.corrected_payload,

        )

        db.add(correction_log)

        correction_logged = True



    db.commit()



    if db_file.checkup_id is not None:
        linked_bio = (
            db.query(BiometricData)
            .filter(
                BiometricData.checkup_id == db_file.checkup_id,
                BiometricData.is_deleted.is_(False),
            )
            .first()
        )
        if linked_bio is not None:
            try:
                evaluate_and_save_biometric_rules(
                    db=db,
                    biometric_data_id=linked_bio.id,
                    skip_if_exists=True,
                )
            except Exception as exc:
                logging.getLogger(__name__).warning(
                    "Auto clinical rule evaluation skipped on verify for biometric_data_id=%s: %s",
                    linked_bio.id,
                    exc,
                )

    log_audit_event(

        db=db,

        user_id=current_user.id,

        action="VERIFY_PARACLINICAL_DOCUMENT",

        target_table="uploaded_files",

        target_id=db_file.id,

        request=request

    )



    create_notification(

        db=db,

        user_id=current_user.id,

        title="Phê duyệt kết quả OCR",

        content=f"Đã đối chiếu và phê duyệt tài liệu cận lâm sàng {db_file.id}.",

        notification_type="system",

        commit=True,

    )

    return {

        "success": True,

        "message": "Đã xác nhận phê duyệt tài liệu cận lâm sàng.",

        "data": {"file_id": str(db_file.id), "status": db_file.status, "correction_logged": correction_logged},

    }

