import json
import logging
import uuid
from contextlib import contextmanager
from datetime import datetime
from typing import Awaitable, Callable, Iterator, Literal, Optional
from uuid import UUID

from fastapi import (
    APIRouter,
    Body,
    Depends,
    File,
    HTTPException,
    Query,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from jose import JWTError, jwt
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.consultation import ConsultationThread
from app.models.user import User
from app.schemas.consultation import (
    AttachmentUploadResponse,
    ConsultationMarkReadResponse,
    ConsultationMessageCreate,
    ConsultationMessageListResponse,
    ConsultationMessageResponse,
    ConsultationThreadCreateRequest,
    ConsultationThreadListResponse,
    ConsultationThreadResponse,
)
from app.services.consultation_service import (
    MAX_ATTACHMENT_BYTES,
    ConsultationConflictError,
    ConsultationError,
    ConsultationForbiddenError,
    ConsultationNotFoundError,
    ConsultationThreadNotClaimedError,
    ConsultationValidationError,
    authorize_typing_targets,
    build_queue_thread_response,
    build_message_response,
    build_thread_response,
    build_thread_responses,
    claim_thread,
    close_thread,
    create_message,
    get_or_create_patient_thread,
    get_thread_list_counts,
    get_user_by_id,
    list_handoff_history,
    list_messages,
    list_threads_for_user,
    mark_thread_read,
    get_previous_doctor_id,
    handoff_thread,
    upload_thread_attachment,
)
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)

router = APIRouter()


def _raise_http_error(exc: ConsultationError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail)


def _ws_role_for_user(user: User) -> str:
    return "patient" if user.role == "pregnant_woman" else "doctor"


@contextmanager
def _ws_db_session(websocket: WebSocket) -> Iterator[Session]:
    """Open a short-lived DB session respecting FastAPI dependency_overrides."""
    override = websocket.app.dependency_overrides.get(get_db)
    if override is not None:
        gen = override()
        db = next(gen)
        try:
            yield db
        finally:
            try:
                next(gen)
            except StopIteration:
                pass
            finally:
                gen.close()
    else:
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()


def _authenticate_ws_token(
    token: Optional[str], db: Session
) -> tuple[Optional[User], Optional[int]]:
    """Validate JWT query token and return (user, close_code_if_rejected)."""
    if not token:
        return None, 4001
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        sub = payload.get("sub")
        if not sub:
            return None, 4001
        user_id = UUID(str(sub))
    except (JWTError, ValueError):
        return None, 4001

    user = get_user_by_id(db, user_id)
    if user is None or not user.is_active:
        return None, 4001
    if user.role not in ("pregnant_woman", "doctor"):
        return None, 4003
    return user, None


async def _publish_message_events(
    db: Session,
    thread: ConsultationThread,
    msg_resp: ConsultationMessageResponse,
) -> None:
    """Publish new_message, queue_alert (if waiting), and notification events."""
    target_user_ids = [str(thread.patient_id)]
    if thread.assigned_doctor_id is not None:
        target_user_ids.append(str(thread.assigned_doctor_id))

    await ws_manager.publish_event(
        event_type="new_message",
        target_user_ids=target_user_ids,
        payload={
            "message": msg_resp.model_dump(mode="json"),
            "thread_id": str(thread.id),
            "priority": thread.priority,
            "patient_unread_count": thread.patient_unread_count,
            "doctor_unread_count": thread.doctor_unread_count,
        },
    )

    if thread.status == "waiting" and msg_resp.sender_role == "patient":
        await _publish_queue_alert(db, thread)
        return

    if msg_resp.sender_role == "patient":
        notif_targets = (
            [str(thread.assigned_doctor_id)]
            if thread.assigned_doctor_id is not None
            else []
        )
        notif_title = "Tin nhắn tư vấn mới"
    else:
        notif_targets = [str(thread.patient_id)]
        notif_title = "Phản hồi từ bác sĩ"

    await ws_manager.publish_event(
        event_type="notification",
        target_user_ids=notif_targets,
        payload={
            "id": str(uuid.uuid4()),
            "type": "consultation_message",
            "title": notif_title,
            "content": "Bạn có tin nhắn tư vấn mới.",
            "thread_id": str(thread.id),
            "created_at": msg_resp.created_at.isoformat(),
        },
    )


async def _publish_queue_alert(db: Session, thread: ConsultationThread) -> None:
    former_doctor_id = get_previous_doctor_id(db, thread)
    await ws_manager.publish_event(
        event_type="queue_alert",
        target_roles=["doctor"],
        excluded_user_ids=[str(former_doctor_id)] if former_doctor_id else None,
        payload={"thread": build_queue_thread_response(thread).model_dump(mode="json"), "message": None},
    )


async def _publish_handoff(db: Session, successor: ConsultationThread, previous_thread_id: UUID) -> None:
    await ws_manager.publish_event(
        event_type="thread_handoff",
        target_user_ids=[str(successor.patient_id)],
        payload={
            "previous_thread_id": str(previous_thread_id),
            "thread": build_thread_response(db, successor).model_dump(mode="json"),
        },
    )
    former_doctor_id = get_previous_doctor_id(db, successor)
    if former_doctor_id:
        await ws_manager.publish_event(
            event_type="thread_handoff",
            target_user_ids=[str(former_doctor_id)],
            payload={"previous_thread_id": str(previous_thread_id), "thread": None},
        )
    await _publish_queue_alert(db, successor)


async def _publish_mark_read_event(
    thread: ConsultationThread,
    reader: User,
    marked_count: int,
    read_at: datetime,
) -> None:
    reader_role = _ws_role_for_user(reader)
    target_user_ids: list[str] = []
    if reader_role == "patient" and thread.assigned_doctor_id is not None:
        target_user_ids = [str(thread.assigned_doctor_id)]
    elif reader_role == "doctor":
        target_user_ids = [str(thread.patient_id)]

    if not target_user_ids:
        return

    await ws_manager.publish_event(
        event_type="messages_read",
        target_user_ids=target_user_ids,
        payload={
            "thread_id": str(thread.id),
            "reader_id": str(reader.id),
            "reader_role": reader_role,
            "read_at": read_at.isoformat(),
            "marked_count": marked_count,
        },
    )


async def _create_and_broadcast_message(
    db: Session,
    thread_id: UUID,
    sender: User,
    payload: ConsultationMessageCreate,
    before_broadcast: Optional[
        Callable[[ConsultationMessageResponse], Awaitable[None]]
    ] = None,
) -> tuple[ConsultationMessageResponse, ConsultationThread]:
    msg, thread = create_message(
        db=db,
        thread_id=thread_id,
        sender=sender,
        payload=payload,
    )
    msg_resp = build_message_response(msg, sender_name=sender.full_name)
    if before_broadcast is not None:
        await before_broadcast(msg_resp)
    await _publish_message_events(db, thread, msg_resp)
    return msg_resp, thread


async def _mark_read_and_broadcast(
    db: Session,
    thread_id: UUID,
    reader: User,
) -> ConsultationMarkReadResponse:
    marked_count, thread = mark_thread_read(db=db, thread_id=thread_id, user=reader)
    read_at = thread.updated_at
    if thread.status != "closed":
        await _publish_mark_read_event(thread, reader, marked_count, read_at)
    return ConsultationMarkReadResponse(
        thread_id=thread_id,
        marked_count=marked_count,
        read_at=read_at,
    )


@router.get("/consultations/threads", response_model=ConsultationThreadListResponse)
def get_consultation_threads(
    scope: Literal["mine", "queue", "all"] = Query(default="mine"),
    status_filter: Optional[Literal["waiting", "active", "closed"]] = Query(
        default=None, alias="status"
    ),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        threads, total = list_threads_for_user(
            db=db,
            user=current_user,
            scope=scope,
            limit=limit,
            offset=offset,
            status_filter=status_filter,
            search=search,
        )
    except ConsultationError as exc:
        _raise_http_error(exc)

    items = build_thread_responses(db, threads, redact_waiting=current_user.role == "doctor")
    queue_count, unread_total = get_thread_list_counts(db, current_user)
    return ConsultationThreadListResponse(
        items=items,
        total=total,
        queue_count=queue_count,
        unread_total=unread_total,
    )


@router.post("/consultations/threads", response_model=ConsultationThreadResponse)
async def create_or_get_consultation_thread(
    response: Response,
    payload: Optional[ConsultationThreadCreateRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "pregnant_woman":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ thai phụ mới có thể khởi tạo luồng tư vấn.",
        )

    subject = payload.subject if payload else None
    thread, created = get_or_create_patient_thread(
        db=db,
        patient_id=current_user.id,
        subject=subject,
    )
    thread_resp = build_thread_response(db, thread)

    if not created:
        response.status_code = status.HTTP_200_OK
    else:
        response.status_code = status.HTTP_201_CREATED
        if thread.status == "waiting":
            await _publish_queue_alert(db, thread)
    return thread_resp


@router.post(
    "/consultations/threads/{thread_id}/claim",
    response_model=ConsultationThreadResponse,
)
async def claim_consultation_thread(
    thread_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        thread = claim_thread(db=db, thread_id=thread_id, doctor=current_user)
    except ConsultationError as exc:
        _raise_http_error(exc)

    thread_resp = build_thread_response(db, thread)
    former_doctor_id = get_previous_doctor_id(db, thread)
    await ws_manager.publish_event(
        event_type="thread_claimed",
        target_user_ids=[str(thread.patient_id)],
        payload={
            "thread_id": str(thread.id),
            "assigned_doctor_id": str(thread.assigned_doctor_id),
            "assigned_doctor_name": thread_resp.assigned_doctor_name or "",
            "status": "active",
        },
    )
    await ws_manager.publish_event(
        event_type="thread_claimed",
        target_roles=["doctor"],
        excluded_user_ids=[str(former_doctor_id)] if former_doctor_id else None,
        payload={"thread_id": str(thread.id), "assigned_doctor_id": None, "assigned_doctor_name": None, "status": "active"},
    )
    return thread_resp


@router.post(
    "/consultations/threads/{thread_id}/release",
    response_model=ConsultationThreadResponse,
)
async def release_consultation_thread(
    thread_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        previous, successor, changed = handoff_thread(db=db, thread_id=thread_id, user=current_user, patient_requested=False)
    except ConsultationError as exc:
        _raise_http_error(exc)

    if changed:
        await _publish_handoff(db, successor, thread_id)
    return build_thread_response(db, previous)


@router.post("/consultations/threads/{thread_id}/change-doctor", response_model=ConsultationThreadResponse)
async def change_consultation_doctor(
    thread_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, thread, changed = handoff_thread(db=db, thread_id=thread_id, user=current_user, patient_requested=True)
    except ConsultationError as exc:
        _raise_http_error(exc)
    if changed:
        await _publish_handoff(db, thread, thread_id)
    return build_thread_response(db, thread)


@router.post(
    "/consultations/threads/{thread_id}/close",
    response_model=ConsultationThreadResponse,
)
def close_consultation_thread(
    thread_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        thread = close_thread(db=db, thread_id=thread_id, user=current_user)
    except ConsultationError as exc:
        _raise_http_error(exc)

    return build_thread_response(db, thread)


@router.get(
    "/consultations/threads/{thread_id}/messages",
    response_model=ConsultationMessageListResponse,
)
def get_consultation_messages(
    thread_id: UUID,
    limit: int = Query(default=50, ge=1, le=100),
    before_id: Optional[UUID] = Query(default=None),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        rows, total, has_more = list_messages(
            db=db,
            thread_id=thread_id,
            user=current_user,
            limit=limit,
            offset=offset,
            before_id=before_id,
        )
    except ConsultationError as exc:
        _raise_http_error(exc)

    items = [build_message_response(m) for m in rows]
    return ConsultationMessageListResponse(items=items, total=total, has_more=has_more)


@router.get(
    "/consultations/threads/{thread_id}/handoff-history",
    response_model=ConsultationMessageListResponse,
)
def get_consultation_handoff_history(
    thread_id: UUID,
    response: Response,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        rows, total, has_more = list_handoff_history(
            db=db, thread_id=thread_id, user=current_user, limit=limit, offset=offset
        )
    except ConsultationError as exc:
        _raise_http_error(exc)

    response.headers["Cache-Control"] = "no-store"
    return ConsultationMessageListResponse(
        items=[build_message_response(message) for message in rows],
        total=total,
        has_more=has_more,
    )


@router.post(
    "/consultations/threads/{thread_id}/messages",
    response_model=ConsultationMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def post_consultation_message(
    thread_id: UUID,
    payload: ConsultationMessageCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        msg_resp, _ = await _create_and_broadcast_message(
            db=db,
            thread_id=thread_id,
            sender=current_user,
            payload=payload,
        )
        return msg_resp
    except ConsultationError as exc:
        _raise_http_error(exc)


@router.post(
    "/consultations/threads/{thread_id}/attachments",
    response_model=AttachmentUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_consultation_attachment(
    thread_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    file_bytes = await file.read(MAX_ATTACHMENT_BYTES + 1)
    try:
        return upload_thread_attachment(
            db=db,
            thread_id=thread_id,
            user=current_user,
            file_bytes=file_bytes,
            original_filename=file.filename or "",
            content_type=file.content_type or "",
        )
    except ConsultationError as exc:
        _raise_http_error(exc)


@router.patch(
    "/consultations/threads/{thread_id}/read",
    response_model=ConsultationMarkReadResponse,
)
async def mark_consultation_thread_read(
    thread_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return await _mark_read_and_broadcast(
            db=db,
            thread_id=thread_id,
            reader=current_user,
        )
    except ConsultationError as exc:
        _raise_http_error(exc)


async def _send_ws_error(
    websocket: WebSocket,
    code: str,
    message: str,
    client_msg_id: Optional[str] = None,
) -> None:
    await websocket.send_json(
        {
            "event": "error",
            "payload": {
                "code": code,
                "message": message,
                "client_msg_id": client_msg_id,
            },
        }
    )


def _map_ws_error_code(exc: ConsultationError) -> str:
    if isinstance(exc, ConsultationNotFoundError):
        return "THREAD_NOT_FOUND"
    if isinstance(exc, ConsultationThreadNotClaimedError):
        return "THREAD_NOT_CLAIMED"
    if isinstance(exc, ConsultationConflictError):
        return "THREAD_CLOSED"
    if isinstance(exc, ConsultationForbiddenError):
        return "FORBIDDEN"
    if isinstance(exc, ConsultationValidationError):
        return "VALIDATION_ERROR"
    return "INTERNAL_ERROR"


@router.websocket("/ws/consultations")
async def consultations_websocket(
    websocket: WebSocket,
    token: Optional[str] = Query(default=None),
):
    with _ws_db_session(websocket) as db:
        user, close_code = _authenticate_ws_token(token, db)
        if user is None or close_code is not None:
            logger.warning("WebSocket auth rejected close_code=%s", close_code or 4001)
            await websocket.close(code=close_code or 4001)
            return
        user_id = user.id
        ws_role = _ws_role_for_user(user)

    await ws_manager.connect(websocket, str(user_id), ws_role)

    try:
        while True:
            raw_text = await websocket.receive_text()
            try:
                raw_frame = json.loads(raw_text)
            except (json.JSONDecodeError, ValueError):
                await _send_ws_error(
                    websocket,
                    "INVALID_EVENT",
                    "Định dạng JSON không hợp lệ.",
                )
                continue

            if not isinstance(raw_frame, dict):
                await _send_ws_error(
                    websocket,
                    "INVALID_EVENT",
                    "Định dạng gói tin không hợp lệ.",
                )
                continue

            event_name = raw_frame.get("event") or raw_frame.get("type")
            payload = raw_frame.get("payload")
            if not isinstance(payload, dict):
                payload = {}

            if event_name == "ping":
                ts = payload.get("timestamp") or datetime.utcnow().isoformat() + "Z"
                await websocket.send_json({"event": "pong", "payload": {"timestamp": ts}})

            elif event_name == "send_message":
                client_msg_id = payload.get("client_msg_id")
                try:
                    thread_id = UUID(str(payload.get("thread_id")))
                    msg_create = ConsultationMessageCreate(
                        message_type=payload.get("message_type", "text"),
                        content=payload.get("content"),
                        attachment_object_key=payload.get("attachment_object_key"),
                        biometric_snapshot=payload.get("biometric_snapshot"),
                        priority_topic=payload.get("priority_topic"),
                    )
                except (ValueError, ValidationError):
                    await _send_ws_error(
                        websocket,
                        "VALIDATION_ERROR",
                        "Dữ liệu tin nhắn không hợp lệ.",
                        client_msg_id=client_msg_id,
                    )
                    continue

                async def _send_ack(created_msg: ConsultationMessageResponse) -> None:
                    await websocket.send_json(
                        {
                            "event": "message_ack",
                            "payload": {
                                "client_msg_id": client_msg_id,
                                "message_id": str(created_msg.id),
                                "thread_id": str(created_msg.thread_id),
                                "created_at": created_msg.created_at.isoformat(),
                            },
                        }
                    )

                with _ws_db_session(websocket) as db:
                    sender = get_user_by_id(db, user_id)
                    if sender is None or not sender.is_active:
                        await _send_ws_error(
                            websocket,
                            "FORBIDDEN",
                            "Tài khoản không còn hoạt động.",
                            client_msg_id=client_msg_id,
                        )
                        continue
                    try:
                        await _create_and_broadcast_message(
                            db=db,
                            thread_id=thread_id,
                            sender=sender,
                            payload=msg_create,
                            before_broadcast=_send_ack,
                        )
                    except ConsultationError as exc:
                        await _send_ws_error(
                            websocket,
                            _map_ws_error_code(exc),
                            exc.detail,
                            client_msg_id=client_msg_id,
                        )
                        continue

            elif event_name == "typing":
                try:
                    thread_id = UUID(str(payload.get("thread_id")))
                except ValueError:
                    await _send_ws_error(
                        websocket, "VALIDATION_ERROR", "thread_id không hợp lệ."
                    )
                    continue

                with _ws_db_session(websocket) as db:
                    actor = get_user_by_id(db, user_id)
                    if actor is None or not actor.is_active:
                        await _send_ws_error(
                            websocket, "FORBIDDEN", "Tài khoản không còn hoạt động."
                        )
                        continue
                    try:
                        target_user_ids = authorize_typing_targets(db, thread_id, actor)
                    except ConsultationError as exc:
                        await _send_ws_error(websocket, _map_ws_error_code(exc), exc.detail)
                        continue

                if target_user_ids:
                    await ws_manager.publish_event(
                        event_type="typing",
                        target_user_ids=target_user_ids,
                        payload={
                            "thread_id": str(thread_id),
                            "user_id": str(user_id),
                            "role": ws_role,
                            "is_typing": bool(payload.get("is_typing", False)),
                        },
                    )

            elif event_name == "mark_read":
                try:
                    thread_id = UUID(str(payload.get("thread_id")))
                except ValueError:
                    await _send_ws_error(
                        websocket, "VALIDATION_ERROR", "thread_id không hợp lệ."
                    )
                    continue

                with _ws_db_session(websocket) as db:
                    reader = get_user_by_id(db, user_id)
                    if reader is None or not reader.is_active:
                        await _send_ws_error(
                            websocket, "FORBIDDEN", "Tài khoản không còn hoạt động."
                        )
                        continue
                    try:
                        await _mark_read_and_broadcast(
                            db=db,
                            thread_id=thread_id,
                            reader=reader,
                        )
                    except ConsultationError as exc:
                        await _send_ws_error(websocket, _map_ws_error_code(exc), exc.detail)
                        continue

            else:
                await _send_ws_error(
                    websocket,
                    "INVALID_EVENT",
                    "Sự kiện WebSocket không được hỗ trợ.",
                )

    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(websocket, str(user_id))
