import uuid
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from starlette.websockets import WebSocketDisconnect

from app.api.deps import get_db
from app.core.database import Base
from app.core.security import create_access_token
from app.models.audit_log import AuditLog
from app.models.consultation import ConsultationMessage, ConsultationThread
from app.models.notification import Notification
from app.models.pregnancy_profile import PregnancyProfile
from app.models.user import User
from app.services.ws_manager import ws_manager

with (
    patch("sqlalchemy.schema.MetaData.create_all"),
    patch("app.core.database.SessionLocal"),
):
    from app.main import app


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(
        bind=engine,
        tables=[
            User.__table__,
            AuditLog.__table__,
            PregnancyProfile.__table__,
            Notification.__table__,
            ConsultationThread.__table__,
            ConsultationMessage.__table__,
        ],
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture()
def client(db_session):
    def _override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    ws_manager._connections.clear()
    ws_manager._user_roles.clear()
    ws_manager._redis = None

    with (
        patch.object(ws_manager, "start_listener", new=AsyncMock()),
        patch.object(ws_manager, "stop_listener", new=AsyncMock()),
        TestClient(app) as test_client,
    ):
        yield test_client

    app.dependency_overrides.clear()
    ws_manager._connections.clear()
    ws_manager._user_roles.clear()


def _create_user(db_session, role: str, full_name: str, is_active: bool = True) -> User:
    user = User(
        id=uuid.uuid4(),
        email=f"{role}-{uuid.uuid4().hex[:8]}@precare.vn",
        password_hash="hashed",
        full_name=full_name,
        role=role,
        is_active=is_active,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _auth_header(user: User) -> dict:
    token = create_access_token(data={"sub": str(user.id), "role": user.role})
    return {"Authorization": f"Bearer {token}"}


def _make_token(user: User, expires_delta: timedelta | None = None) -> str:
    return create_access_token(
        data={"sub": str(user.id), "role": user.role},
        expires_delta=expires_delta,
    )


def test_create_thread_patient_and_forbidden_doctor(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")

    # Doctor cannot create a patient thread
    doc_resp = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Test"},
        headers=_auth_header(doctor),
    )
    assert doc_resp.status_code == 403

    # Patient creates thread -> 201 Created
    resp1 = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Hoi ve chi so AC"},
        headers=_auth_header(patient),
    )
    assert resp1.status_code == 201
    data1 = resp1.json()
    assert data1["patient_id"] == str(patient.id)
    assert data1["status"] == "waiting"
    assert data1["subject"] == "Hoi ve chi so AC"

    # Calling again returns existing open thread -> 200 OK
    resp2 = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Hoi them"},
        headers=_auth_header(patient),
    )
    assert resp2.status_code == 200
    assert resp2.json()["id"] == data1["id"]


def test_list_claim_release_and_conflict(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor_a = _create_user(db_session, "doctor", "BS. Nguyen A")
    doctor_b = _create_user(db_session, "doctor", "BS. Tran B")

    create_resp = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Tu van"},
        headers=_auth_header(patient),
    )
    assert create_resp.status_code == 201
    thread_id = create_resp.json()["id"]

    # Doctor sees waiting thread in queue
    list_resp = client.get(
        "/api/v1/consultations/threads?scope=queue",
        headers=_auth_header(doctor_a),
    )
    assert list_resp.status_code == 200
    list_data = list_resp.json()
    assert list_data["total"] == 1
    assert list_data["queue_count"] == 1
    assert list_data["items"][0]["id"] == thread_id

    # Doctor A claims thread -> 200
    claim_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/claim",
        headers=_auth_header(doctor_a),
    )
    assert claim_resp.status_code == 200
    assert claim_resp.json()["status"] == "active"
    assert claim_resp.json()["assigned_doctor_id"] == str(doctor_a.id)

    # Doctor B tries to claim already-claimed thread -> 409 Conflict
    conflict_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/claim",
        headers=_auth_header(doctor_b),
    )
    assert conflict_resp.status_code == 409

    # Doctor B cannot release Doctor A's thread -> 403
    bad_release = client.post(
        f"/api/v1/consultations/threads/{thread_id}/release",
        headers=_auth_header(doctor_b),
    )
    assert bad_release.status_code == 403

    # Doctor A releases the case and receives the archived conversation.
    release_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/release",
        headers=_auth_header(doctor_a),
    )
    assert release_resp.status_code == 200
    assert release_resp.json()["status"] == "closed"
    assert release_resp.json()["assigned_doctor_id"] == str(doctor_a.id)
    assert release_resp.json()["id"] == thread_id


def test_release_handoff_history_is_only_visible_to_the_new_assignee(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Patient test")
    former = _create_user(db_session, "doctor", "Doctor A")
    successor = _create_user(db_session, "doctor", "Doctor B")
    unrelated = _create_user(db_session, "doctor", "Doctor C")
    patient_headers, former_headers, successor_headers, unrelated_headers = map(
        _auth_header, (patient, former, successor, unrelated)
    )
    base = "/api/v1/consultations/threads"
    old_id = client.post(base, json={}, headers=patient_headers).json()["id"]
    old_path = f"{base}/{old_id}"
    assert client.post(f"{old_path}/claim", headers=former_headers).status_code == 200
    assert client.get(f"{old_path}/handoff-history", headers=former_headers).json()["items"] == []
    original_messages = []
    for number in range(1, 4):
        for headers, content in (
            (patient_headers, f"Test question {number}"),
            (former_headers, f"Test reply {number}"),
        ):
            sent = client.post(f"{old_path}/messages", json={"content": content}, headers=headers)
            assert sent.status_code == 201
            original_messages.append(sent.json())
    assert client.post(f"{old_path}/release", headers=former_headers).status_code == 200

    queue_item, = client.get(f"{base}?scope=queue", headers=successor_headers).json()["items"]
    assert queue_item["last_message_preview"] is None
    new_path = f"{base}/{queue_item['id']}"
    history_path = f"{new_path}/handoff-history"
    assert client.get(history_path, headers=successor_headers).status_code == 403
    assert client.post(f"{new_path}/claim", headers=successor_headers).status_code == 200
    assert client.get(f"{old_path}/messages", headers=successor_headers).status_code == 403
    for headers in (patient_headers, former_headers, unrelated_headers):
        assert client.get(history_path, headers=headers).status_code == 403

    page = client.get(history_path, params={"limit": 4}, headers=successor_headers)
    assert page.status_code == 200
    assert page.headers["Cache-Control"] == "no-store"
    assert page.json()["items"] == original_messages[2:]
    assert page.json()["total"] == 6
    assert page.json()["has_more"] is True
    older = client.get(history_path, params={"limit": 4, "offset": 4}, headers=successor_headers)
    assert older.status_code == 200
    assert older.json()["items"] == original_messages[:2]
    assert older.json()["has_more"] is False
    assert client.get(f"{new_path}/messages", headers=successor_headers).json()["items"] == []

    follow_up = client.post(
        f"{new_path}/messages", json={"content": "Test follow-up"}, headers=patient_headers
    )
    assert follow_up.status_code == 201
    assert client.get(f"{new_path}/messages", headers=former_headers).status_code == 403
    assert client.get(f"{old_path}/messages", headers=former_headers).json()["items"] == original_messages
    assert client.post(f"{new_path}/release", headers=successor_headers).status_code == 200
    assert client.get(history_path, headers=successor_headers).status_code == 403
    next_item, = client.get(f"{base}?scope=queue", headers=unrelated_headers).json()["items"]
    next_path = f"{base}/{next_item['id']}"
    assert client.get(f"{next_path}/handoff-history", headers=unrelated_headers).status_code == 403
    assert client.post(f"{next_path}/claim", headers=unrelated_headers).status_code == 200
    history = client.get(f"{next_path}/handoff-history", headers=unrelated_headers)
    assert history.status_code == 200
    assert history.json()["items"] == [*original_messages, follow_up.json()]


def test_patient_handoff_keeps_old_history_and_limits_queue_and_realtime_access(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    former = _create_user(db_session, "doctor", "BS. A")
    next_doctor = _create_user(db_session, "doctor", "BS. B")
    patient_headers = _auth_header(patient)
    former_headers = _auth_header(former)
    next_headers = _auth_header(next_doctor)
    base = "/api/v1/consultations/threads"
    old_id = client.post(base, json={}, headers=patient_headers).json()["id"]
    old_path = f"{base}/{old_id}"
    assert client.post(f"{old_path}/claim", headers=former_headers).status_code == 200
    assert client.post(
        f"{old_path}/messages", json={"content": "Older message"}, headers=former_headers
    ).status_code == 201
    assert client.post(f"{old_path}/change-doctor", headers=former_headers).status_code == 403

    with (
        client.websocket_connect(f"/api/v1/ws/consultations?token={_make_token(patient)}") as patient_ws,
        client.websocket_connect(f"/api/v1/ws/consultations?token={_make_token(former)}") as former_ws,
        client.websocket_connect(f"/api/v1/ws/consultations?token={_make_token(next_doctor)}") as next_ws,
    ):
        changed = client.post(f"{old_path}/change-doctor", headers=patient_headers)
        assert changed.status_code == 200
        new_id = changed.json()["id"]
        new_path = f"{base}/{new_id}"
        assert changed.json()["previous_thread_id"] == old_id
        assert new_id != old_id
        assert patient_ws.receive_json()["payload"]["thread"]["id"] == new_id
        assert former_ws.receive_json()["payload"] == {"previous_thread_id": old_id, "thread": None}
        queue_event = next_ws.receive_json()
        assert queue_event["event"] == "queue_alert"
        assert queue_event["payload"]["thread"]["patient_id"] is None
        assert queue_event["payload"]["message"] is None
        assert client.post(f"{old_path}/change-doctor", headers=patient_headers).json()["id"] == new_id

        assert client.get(f"{base}?scope=queue", headers=former_headers).json()["items"] == []
        assert client.post(f"{new_path}/claim", headers=former_headers).status_code == 409
        assert client.post(f"{old_path}/messages", json={"content": "Late message"}, headers=former_headers).status_code == 409
        assert client.get(f"{new_path}/messages", headers=next_headers).status_code == 403
        assert client.post(
            f"{new_path}/messages",
            json={"content": "Test reduced movement", "priority_topic": "reduced_fetal_movement"},
            headers=patient_headers,
        ).status_code == 201
        assert patient_ws.receive_json()["event"] == "new_message"
        queue_update = next_ws.receive_json()
        assert queue_update["event"] == "queue_alert"
        assert queue_update["payload"]["thread"]["priority"] == 2
        assert queue_update["payload"]["thread"]["last_message_preview"] is None
        assert queue_update["payload"]["message"] is None

        assert client.post(f"{new_path}/claim", headers=next_headers).status_code == 200
        claim_event = patient_ws.receive_json()
        assert claim_event["event"] == "thread_claimed"
        assert claim_event["payload"]["assigned_doctor_id"] == str(next_doctor.id)
        former_ws.send_json({"event": "ping", "payload": {"timestamp": "after-handoff"}})
        assert former_ws.receive_json()["event"] == "pong"
        assert client.get(f"{new_path}/messages", headers=former_headers).status_code == 403
        new_history = client.get(f"{new_path}/messages", headers=next_headers).json()["items"]
        assert [message["content"] for message in new_history] == ["Test reduced movement"]
        old_history = client.get(f"{old_path}/messages", headers=former_headers).json()["items"]
        assert [message["content"] for message in old_history] == ["Older message"]
        assert client.patch(f"{old_path}/read", headers=patient_headers).json()["marked_count"] == 0

    changes = db_session.query(AuditLog).filter_by(action="consultation_doctor_change").all()
    assert [(entry.user_id, str(entry.target_id)) for entry in changes] == [(patient.id, old_id)]


def test_messages_read_and_close_rest_flow(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")

    thread_id = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Hoi dap"},
        headers=_auth_header(patient),
    ).json()["id"]

    # Doctor claims thread
    assert (
        client.post(
            f"/api/v1/consultations/threads/{thread_id}/claim",
            headers=_auth_header(doctor),
        ).status_code
        == 200
    )

    # Doctor sends a text message -> 201
    msg_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        json={"message_type": "text", "content": "Chao em, em cu mo ta nhe."},
        headers=_auth_header(doctor),
    )
    assert msg_resp.status_code == 201
    assert msg_resp.json()["sender_role"] == "doctor"
    assert msg_resp.json()["content"] == "Chao em, em cu mo ta nhe."

    # Patient lists messages -> 200
    history_resp = client.get(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        headers=_auth_header(patient),
    )
    assert history_resp.status_code == 200
    assert history_resp.json()["total"] == 1
    assert history_resp.json()["has_more"] is False

    # Patient marks thread read -> 200
    read_resp = client.patch(
        f"/api/v1/consultations/threads/{thread_id}/read",
        headers=_auth_header(patient),
    )
    assert read_resp.status_code == 200
    assert read_resp.json()["marked_count"] == 1

    # Patient closes thread -> 200
    close_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/close",
        headers=_auth_header(patient),
    )
    assert close_resp.status_code == 200
    assert close_resp.json()["status"] == "closed"

    # Sending message to closed thread -> 409
    closed_msg = client.post(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        json={"message_type": "text", "content": "Thu gui sau khi dong"},
        headers=_auth_header(patient),
    )
    assert closed_msg.status_code == 409


def test_attachment_upload_validation_and_success(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    thread_id = client.post(
        "/api/v1/consultations/threads",
        json={},
        headers=_auth_header(patient),
    ).json()["id"]

    # Invalid file type -> 400
    bad_type = client.post(
        f"/api/v1/consultations/threads/{thread_id}/attachments",
        files={"file": ("doc.pdf", b"%PDF-1.4", "application/pdf")},
        headers=_auth_header(patient),
    )
    assert bad_type.status_code == 400

    # Oversized file (> 10 MB) -> 413
    oversized = client.post(
        f"/api/v1/consultations/threads/{thread_id}/attachments",
        files={"file": ("big.png", b"x" * (10 * 1024 * 1024 + 1), "image/png")},
        headers=_auth_header(patient),
    )
    assert oversized.status_code == 413

    # Valid image -> 201
    with (
        patch("app.services.consultation_service.storage_service.client", new=MagicMock()),
        patch(
            "app.services.consultation_service.storage_service.generate_presigned_view_url",
            return_value="https://minio.local/presigned",
        ),
    ):
        ok_resp = client.post(
            f"/api/v1/consultations/threads/{thread_id}/attachments",
            files={"file": ("scan.png", b"\x89PNG\r\n\x1a\n", "image/png")},
            headers=_auth_header(patient),
        )
    assert ok_resp.status_code == 201
    assert ok_resp.json()["attachment_object_key"].startswith(f"consultations/{thread_id}/")
    assert ok_resp.json()["preview_url"] == "https://minio.local/presigned"


def test_ws_invalid_or_inactive_token_closes_4001(client, db_session):
    inactive = _create_user(db_session, "pregnant_woman", "Inactive", is_active=False)
    expired_user = _create_user(db_session, "doctor", "Expired Doc")
    expired_token = _make_token(expired_user, expires_delta=timedelta(minutes=-5))

    for bad_token in ["invalid.jwt.token", _make_token(inactive), expired_token]:
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with client.websocket_connect(f"/api/v1/ws/consultations?token={bad_token}"):
                pass
        assert exc_info.value.code == 4001

    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect("/api/v1/ws/consultations"):
            pass
    assert exc_info.value.code == 4001


def test_ws_ping_and_send_message_ack_and_realtime_delivery(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")

    thread_id = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "WS test"},
        headers=_auth_header(patient),
    ).json()["id"]
    client.post(
        f"/api/v1/consultations/threads/{thread_id}/claim",
        headers=_auth_header(doctor),
    )

    patient_token = _make_token(patient)
    doctor_token = _make_token(doctor)

    with (
        client.websocket_connect(f"/api/v1/ws/consultations?token={patient_token}") as ws_patient,
        client.websocket_connect(f"/api/v1/ws/consultations?token={doctor_token}") as ws_doctor,
    ):
        # 1. Ping / Pong
        ws_patient.send_json({"event": "ping", "payload": {"timestamp": "2026-12-06T08:00:00Z"}})
        pong = ws_patient.receive_json()
        assert pong["event"] == "pong"
        assert pong["payload"]["timestamp"] == "2026-12-06T08:00:00Z"

        # 2. Patient sends message via WS -> receives message_ack, doctor receives new_message
        ws_patient.send_json(
            {
                "event": "send_message",
                "payload": {
                    "client_msg_id": "tmp-123",
                    "thread_id": thread_id,
                    "message_type": "text",
                    "content": "Em gui bac si cau hoi qua WS.",
                    "priority_topic": "bleeding_or_fluid",
                },
            }
        )
        ack = ws_patient.receive_json()
        assert ack["event"] == "message_ack"
        assert ack["payload"]["client_msg_id"] == "tmp-123"
        assert ack["payload"]["thread_id"] == thread_id

        doc_event1 = ws_doctor.receive_json()
        doc_event2 = ws_doctor.receive_json()
        events_by_name = {doc_event1["event"]: doc_event1, doc_event2["event"]: doc_event2}
        assert "new_message" in events_by_name
        assert events_by_name["new_message"]["payload"]["message"]["content"] == "Em gui bac si cau hoi qua WS."
        assert events_by_name["new_message"]["payload"]["priority"] == 2
        assert "notification" in events_by_name

        # 3. Verify message is persisted in DB
        msgs = db_session.query(ConsultationMessage).filter(ConsultationMessage.thread_id == uuid.UUID(thread_id)).all()
        assert len(msgs) == 1
        assert msgs[0].content == "Em gui bac si cau hoi qua WS."

    response = client.post(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        json={"message_type": "text", "content": "Synthetic follow-up", "priority_topic": "abdominal_pain"},
        headers=_auth_header(patient),
    )
    assert response.status_code == 201
    threads = client.get("/api/v1/consultations/threads", headers=_auth_header(doctor)).json()["items"]
    assert [(entry["id"], entry["priority"]) for entry in threads] == [(thread_id, 2)]


def test_patient_rest_priority_is_visible_in_shared_queue(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")
    thread = client.post("/api/v1/consultations/threads", json={}, headers=_auth_header(patient)).json()
    assert thread["priority"] == 0

    response = client.post(
        f"/api/v1/consultations/threads/{thread['id']}/messages",
        json={"message_type": "text", "content": "Synthetic question", "priority_topic": "swelling_or_blood_pressure"},
        headers=_auth_header(patient),
    )
    assert response.status_code == 201
    queue = client.get("/api/v1/consultations/threads?scope=queue", headers=_auth_header(doctor)).json()["items"]
    assert [(entry["id"], entry["priority"]) for entry in queue] == [(thread["id"], 1)]


def test_messages_before_id_pagination_has_more_true(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")

    thread_id = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Pagination"},
        headers=_auth_header(patient),
    ).json()["id"]
    client.post(
        f"/api/v1/consultations/threads/{thread_id}/claim",
        headers=_auth_header(doctor),
    )

    msg_ids = []
    for i in range(3):
        resp = client.post(
            f"/api/v1/consultations/threads/{thread_id}/messages",
            json={"message_type": "text", "content": f"Msg {i}"},
            headers=_auth_header(patient),
        )
        assert resp.status_code == 201
        msg_ids.append(resp.json()["id"])

    # Fetch 1 message before the latest message -> should return msg 1 and has_more=True (msg 0 remains)
    page = client.get(
        f"/api/v1/consultations/threads/{thread_id}/messages?limit=1&before_id={msg_ids[2]}",
        headers=_auth_header(doctor),
    )
    assert page.status_code == 200
    data = page.json()
    assert data["total"] == 3
    assert data["has_more"] is True
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == msg_ids[1]


def test_ws_malformed_json_typing_and_mark_read(client, db_session):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu A")
    doctor = _create_user(db_session, "doctor", "BS. Nguyen A")

    thread_id = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "WS events"},
        headers=_auth_header(patient),
    ).json()["id"]
    client.post(
        f"/api/v1/consultations/threads/{thread_id}/claim",
        headers=_auth_header(doctor),
    )
    # Patient sends 1 message via REST so doctor has 1 unread message
    client.post(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        json={"message_type": "text", "content": "Cau hoi"},
        headers=_auth_header(patient),
    )

    patient_token = _make_token(patient)
    doctor_token = _make_token(doctor)

    with (
        client.websocket_connect(f"/api/v1/ws/consultations?token={patient_token}") as ws_patient,
        client.websocket_connect(f"/api/v1/ws/consultations?token={doctor_token}") as ws_doctor,
    ):
        # 1. Malformed non-JSON frame -> receives INVALID_EVENT error without closing loop
        ws_patient.send_text("not-valid-json{{{")
        err_frame = ws_patient.receive_json()
        assert err_frame["event"] == "error"
        assert err_frame["payload"]["code"] == "INVALID_EVENT"

        # 2. Patient sends typing -> doctor receives typing
        ws_patient.send_json(
            {"event": "typing", "payload": {"thread_id": thread_id, "is_typing": True}}
        )
        typing_evt = ws_doctor.receive_json()
        assert typing_evt["event"] == "typing"
        assert typing_evt["payload"]["thread_id"] == thread_id
        assert typing_evt["payload"]["role"] == "patient"
        assert typing_evt["payload"]["is_typing"] is True

        # 3. Doctor sends mark_read -> patient receives messages_read and unread count resets
        ws_doctor.send_json({"event": "mark_read", "payload": {"thread_id": thread_id}})
        read_evt = ws_patient.receive_json()
        assert read_evt["event"] == "messages_read"
        assert read_evt["payload"]["thread_id"] == thread_id
        assert read_evt["payload"]["reader_role"] == "doctor"
        assert read_evt["payload"]["marked_count"] == 1

        thread_row = (
            db_session.query(ConsultationThread)
            .filter(ConsultationThread.id == uuid.UUID(thread_id))
            .first()
        )
        assert thread_row.doctor_unread_count == 0


def test_doctor_send_message_to_waiting_thread_returns_409_and_ws_thread_not_claimed(
    client, db_session
):
    patient = _create_user(db_session, "pregnant_woman", "Thai phu Wait")
    doctor = _create_user(db_session, "doctor", "BS. Wait")

    thread_resp = client.post(
        "/api/v1/consultations/threads",
        json={"subject": "Hoi cho claim"},
        headers=_auth_header(patient),
    )
    assert thread_resp.status_code == 201
    thread_id = thread_resp.json()["id"]

    # REST POST before claim -> 409 Conflict
    rest_resp = client.post(
        f"/api/v1/consultations/threads/{thread_id}/messages",
        json={"message_type": "text", "content": "Chao em"},
        headers=_auth_header(doctor),
    )
    assert rest_resp.status_code == 409

    # WS send_message before claim -> error code THREAD_NOT_CLAIMED
    doc_token = _make_token(doctor)
    with client.websocket_connect(f"/api/v1/ws/consultations?token={doc_token}") as ws_doc:
        ws_doc.send_json(
            {
                "event": "send_message",
                "payload": {
                    "thread_id": thread_id,
                    "message_type": "text",
                    "content": "Chao em",
                    "client_msg_id": "cli-wait-1",
                },
            }
        )
        err_evt = ws_doc.receive_json()
        assert err_evt["event"] == "error"
        assert err_evt["payload"]["code"] == "THREAD_NOT_CLAIMED"
        assert err_evt["payload"]["client_msg_id"] == "cli-wait-1"
