import asyncio
import json
import logging
from unittest.mock import AsyncMock, MagicMock, patch

from app.services.ws_manager import ConsultationWSManager, ws_manager


def _make_mock_ws(fail_on_send: bool = False) -> MagicMock:
    ws = MagicMock()
    ws.accept = AsyncMock()
    if fail_on_send:
        ws.send_json = AsyncMock(side_effect=RuntimeError("Connection closed"))
    else:
        ws.send_json = AsyncMock()
    return ws


def test_global_singleton_exists():
    assert isinstance(ws_manager, ConsultationWSManager)


def test_dispatch_local_event_to_target_user_ids():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        patient_ws = _make_mock_ws()
        doctor_ws = _make_mock_ws()
        other_doctor_ws = _make_mock_ws()

        await manager.connect(patient_ws, "patient-1", "patient")
        await manager.connect(doctor_ws, "doctor-1", "doctor")
        await manager.connect(other_doctor_ws, "doctor-2", "doctor")

        payload = {"thread_id": "thread-1", "message": {"id": "msg-1"}}
        await manager.dispatch_local_event(
            {
                "event": "new_message",
                "target_user_ids": ["patient-1", "doctor-1"],
                "target_roles": [],
                "payload": payload,
            }
        )

        expected_frame = {"event": "new_message", "payload": payload}
        patient_ws.send_json.assert_awaited_once_with(expected_frame)
        doctor_ws.send_json.assert_awaited_once_with(expected_frame)
        other_doctor_ws.send_json.assert_not_awaited()

    asyncio.run(_run())


def test_dispatch_local_event_to_target_roles_doctor():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        patient_ws = _make_mock_ws()
        doctor1_ws = _make_mock_ws()
        doctor2_ws = _make_mock_ws()

        await manager.connect(patient_ws, "patient-1", "patient")
        await manager.connect(doctor1_ws, "doctor-1", "doctor")
        await manager.connect(doctor2_ws, "doctor-2", "doctor")

        payload = {"thread": {"id": "thread-1", "status": "waiting"}, "message": None}
        await manager.dispatch_local_event(
            {
                "event": "queue_alert",
                "target_user_ids": [],
                "target_roles": ["doctor"],
                "payload": payload,
            }
        )

        expected_frame = {"event": "queue_alert", "payload": payload}
        doctor1_ws.send_json.assert_awaited_once_with(expected_frame)
        doctor2_ws.send_json.assert_awaited_once_with(expected_frame)
        patient_ws.send_json.assert_not_awaited()

    asyncio.run(_run())


def test_dispatch_local_event_deduplicates_user_in_both_ids_and_roles():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        doctor_ws = _make_mock_ws()
        patient_ws = _make_mock_ws()

        await manager.connect(doctor_ws, "doctor-1", "doctor")
        await manager.connect(patient_ws, "patient-1", "patient")

        payload = {"thread_id": "thread-1", "status": "active"}
        await manager.dispatch_local_event(
            {
                "event": "thread_claimed",
                "target_user_ids": ["patient-1", "doctor-1"],
                "target_roles": ["doctor"],
                "payload": payload,
            }
        )

        doctor_ws.send_json.assert_awaited_once()
        patient_ws.send_json.assert_awaited_once()

    asyncio.run(_run())


def test_dropped_connection_is_cleaned_up_without_affecting_others():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        broken_ws = _make_mock_ws(fail_on_send=True)
        healthy_ws = _make_mock_ws(fail_on_send=False)

        await manager.connect(broken_ws, "doctor-1", "doctor")
        await manager.connect(healthy_ws, "doctor-2", "doctor")

        await manager.dispatch_local_event(
            {
                "event": "queue_alert",
                "target_user_ids": [],
                "target_roles": ["doctor"],
                "payload": {"thread": {"id": "thread-1"}},
            }
        )

        healthy_ws.send_json.assert_awaited_once()
        assert "doctor-1" not in manager._connections
        assert "doctor-2" in manager._connections

    asyncio.run(_run())


def test_disconnect_removes_only_target_socket():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        ws1 = _make_mock_ws()
        ws2 = _make_mock_ws()

        await manager.connect(ws1, "patient-1", "patient")
        await manager.connect(ws2, "patient-1", "patient")

        manager.disconnect(ws1, "patient-1")
        await manager.dispatch_local_event(
            {
                "event": "pong",
                "target_user_ids": ["patient-1"],
                "target_roles": [],
                "payload": {"timestamp": "2026-12-06T08:15:00Z"},
            }
        )

        ws1.send_json.assert_not_awaited()
        ws2.send_json.assert_awaited_once()

        manager.disconnect(ws2, "patient-1")
        assert "patient-1" not in manager._connections

    asyncio.run(_run())


def test_publish_event_uses_redis_when_available():
    async def _run():
        mock_redis = AsyncMock()
        mock_redis.publish = AsyncMock(return_value=1)

        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        manager._redis = mock_redis

        await manager.publish_event(
            event_type="new_message",
            target_user_ids=["patient-1"],
            target_roles=[],
            payload={"thread_id": "t-1"},
        )

        mock_redis.publish.assert_awaited_once()
        channel, raw_msg = mock_redis.publish.call_args.args
        assert channel == "consultation:events"
        parsed = json.loads(raw_msg)
        assert parsed == {
            "event": "new_message",
            "target_user_ids": ["patient-1"],
            "target_roles": [],
            "payload": {"thread_id": "t-1"},
        }

    asyncio.run(_run())


def test_publish_event_falls_back_to_local_dispatch_when_redis_unavailable(caplog):
    async def _run():
        mock_redis = AsyncMock()
        mock_redis.publish = AsyncMock(side_effect=ConnectionError("Redis down"))

        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        manager._redis = mock_redis

        patient_ws = _make_mock_ws()
        await manager.connect(patient_ws, "patient-1", "patient")

        with caplog.at_level(logging.WARNING):
            await manager.publish_event(
                event_type="new_message",
                target_user_ids=["patient-1"],
                target_roles=[],
                payload={"thread_id": "t-1", "secret_patient_name": "Nguyen Van A"},
            )

        patient_ws.send_json.assert_awaited_once_with(
            {"event": "new_message", "payload": {"thread_id": "t-1", "secret_patient_name": "Nguyen Van A"}}
        )
        assert "Nguyen Van A" not in caplog.text

    asyncio.run(_run())


def test_start_listener_handles_redis_connection_failure_gracefully():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        with patch("app.services.ws_manager.aioredis.from_url", side_effect=ConnectionError("No Redis")):
            await manager.start_listener()
            await manager.stop_listener()

    asyncio.run(_run())


def test_listener_receives_redis_message_and_dispatches_locally():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        doctor_ws = _make_mock_ws()
        await manager.connect(doctor_ws, "doctor-1", "doctor")

        event_data = json.dumps(
            {
                "event": "queue_alert",
                "target_user_ids": [],
                "target_roles": ["doctor"],
                "payload": {"thread": {"id": "t-99"}},
            }
        )

        class FakePubSub:
            def __init__(self):
                self._messages = [
                    {"type": "subscribe", "data": 1},
                    {"type": "message", "data": event_data},
                ]
                self.unsubscribed = False
                self.closed = False

            async def subscribe(self, channel: str):
                assert channel == "consultation:events"

            async def get_message(self, ignore_subscribe_messages: bool = True, timeout: float = 1.0):
                if self._messages:
                    msg = self._messages.pop(0)
                    if ignore_subscribe_messages and msg["type"] != "message":
                        return None
                    return msg
                await asyncio.sleep(0.05)
                return None

            async def unsubscribe(self, channel: str):
                self.unsubscribed = True

            async def aclose(self):
                self.closed = True

        fake_pubsub = FakePubSub()
        fake_redis = MagicMock()
        fake_redis.ping = AsyncMock(return_value=True)
        fake_redis.pubsub = MagicMock(return_value=fake_pubsub)
        fake_redis.aclose = AsyncMock()

        with patch("app.services.ws_manager.aioredis.from_url", return_value=fake_redis):
            await manager.start_listener()
            await asyncio.sleep(0.1)
            await manager.stop_listener()

        doctor_ws.send_json.assert_awaited_once_with(
            {"event": "queue_alert", "payload": {"thread": {"id": "t-99"}}}
        )
        assert fake_pubsub.closed is True
        fake_redis.aclose.assert_awaited_once()

    asyncio.run(_run())


def test_publish_event_falls_back_when_redis_client_is_none():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        assert manager._redis is None

        patient_ws = _make_mock_ws()
        await manager.connect(patient_ws, "patient-1", "patient")

        await manager.publish_event(
            event_type="new_message",
            target_user_ids=["patient-1"],
            target_roles=[],
            payload={"thread_id": "t-2"},
        )

        patient_ws.send_json.assert_awaited_once_with(
            {"event": "new_message", "payload": {"thread_id": "t-2"}}
        )

    asyncio.run(_run())


def test_dispatch_local_event_timeout_drops_stalled_socket_without_blocking_others():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        stalled_ws = MagicMock()
        stalled_ws.accept = AsyncMock()

        async def _slow_send(_frame):
            await asyncio.sleep(1.0)

        stalled_ws.send_json = AsyncMock(side_effect=_slow_send)
        healthy_ws = _make_mock_ws()

        await manager.connect(stalled_ws, "doctor-1", "doctor")
        await manager.connect(healthy_ws, "doctor-2", "doctor")

        real_wait_for = asyncio.wait_for

        async def _fast_wait_for(coro, timeout=None):
            return await real_wait_for(coro, timeout=0.02)

        with patch("app.services.ws_manager.asyncio.wait_for", side_effect=_fast_wait_for):
            await manager.dispatch_local_event(
                {
                    "event": "queue_alert",
                    "target_user_ids": [],
                    "target_roles": ["doctor"],
                    "payload": {"thread": {"id": "t-1"}},
                }
            )

        healthy_ws.send_json.assert_awaited_once()
        assert "doctor-1" not in manager._connections
        assert "doctor-2" in manager._connections

    asyncio.run(_run())


def test_listen_loop_ignores_invalid_and_non_dict_json():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        doctor_ws = _make_mock_ws()
        await manager.connect(doctor_ws, "doctor-1", "doctor")

        valid_event = json.dumps(
            {
                "event": "queue_alert",
                "target_user_ids": [],
                "target_roles": ["doctor"],
                "payload": {"thread": {"id": "t-ok"}},
            }
        )

        class FakePubSub:
            def __init__(self):
                self._messages = [
                    {"type": "message", "data": "{not-valid-json"},
                    {"type": "message", "data": "[1, 2, 3]"},
                    {"type": "message", "data": '"just-a-string"'},
                    {"type": "message", "data": valid_event},
                ]

            async def subscribe(self, channel: str):
                pass

            async def get_message(self, ignore_subscribe_messages: bool = True, timeout: float = 1.0):
                if self._messages:
                    return self._messages.pop(0)
                await asyncio.sleep(0.05)
                return None

            async def unsubscribe(self, channel: str):
                pass

            async def aclose(self):
                pass

        fake_redis = MagicMock()
        fake_redis.ping = AsyncMock(return_value=True)
        fake_redis.pubsub = MagicMock(return_value=FakePubSub())
        fake_redis.aclose = AsyncMock()

        with patch("app.services.ws_manager.aioredis.from_url", return_value=fake_redis):
            await manager.start_listener()
            await asyncio.sleep(0.1)
            await manager.stop_listener()

        doctor_ws.send_json.assert_awaited_once_with(
            {"event": "queue_alert", "payload": {"thread": {"id": "t-ok"}}}
        )

    asyncio.run(_run())


def test_listen_loop_reconnects_with_exponential_backoff_on_error():
    async def _run():
        manager = ConsultationWSManager(redis_url="redis://localhost:6379/0")
        doctor_ws = _make_mock_ws()
        await manager.connect(doctor_ws, "doctor-1", "doctor")

        recovered_event = json.dumps(
            {
                "event": "queue_alert",
                "target_user_ids": [],
                "target_roles": ["doctor"],
                "payload": {"thread": {"id": "t-recovered"}},
            }
        )

        class FailingPubSub:
            def __init__(self, fail_count: int):
                self.fail_count = fail_count
                self.closed = False

            async def subscribe(self, channel: str):
                pass

            async def get_message(self, ignore_subscribe_messages: bool = True, timeout: float = 1.0):
                if self.fail_count > 0:
                    self.fail_count -= 1
                    raise ConnectionError("Redis restarted")
                await asyncio.sleep(0.05)
                return None

            async def unsubscribe(self, channel: str):
                pass

            async def aclose(self):
                self.closed = True

        class RecoveredPubSub:
            def __init__(self):
                self._sent = False
                self.closed = False

            async def subscribe(self, channel: str):
                pass

            async def get_message(self, ignore_subscribe_messages: bool = True, timeout: float = 1.0):
                if not self._sent:
                    self._sent = True
                    return {"type": "message", "data": recovered_event}
                await asyncio.sleep(0.05)
                return None

            async def unsubscribe(self, channel: str):
                pass

            async def aclose(self):
                self.closed = True

        pubsub_1 = FailingPubSub(fail_count=1)
        pubsub_2 = FailingPubSub(fail_count=1)
        pubsub_3 = RecoveredPubSub()

        def _make_redis(ps):
            client = MagicMock()
            client.ping = AsyncMock(return_value=True)
            client.pubsub = MagicMock(return_value=ps)
            client.aclose = AsyncMock()
            return client

        clients = [_make_redis(pubsub_1), _make_redis(pubsub_2), _make_redis(pubsub_3)]
        sleep_calls = []
        real_sleep = asyncio.sleep

        async def _fake_sleep(delay: float):
            sleep_calls.append(delay)
            await real_sleep(0.01)

        with patch("app.services.ws_manager.aioredis.from_url", side_effect=clients), patch(
            "app.services.ws_manager.asyncio.sleep", side_effect=_fake_sleep
        ):
            await manager.start_listener()
            await real_sleep(0.15)
            await manager.stop_listener()

        assert pubsub_1.closed is True
        assert pubsub_2.closed is True
        assert pubsub_3.closed is True
        assert sleep_calls[:2] == [1.0, 2.0]
        doctor_ws.send_json.assert_awaited_once_with(
            {"event": "queue_alert", "payload": {"thread": {"id": "t-recovered"}}}
        )

    asyncio.run(_run())
