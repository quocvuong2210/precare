import asyncio
import json
import logging
from typing import Any, Dict, List, Optional

import redis.asyncio as aioredis
from fastapi import WebSocket

from app.core.config import settings

logger = logging.getLogger(__name__)

CONSULTATION_EVENTS_CHANNEL = "consultation:events"


class ConsultationWSManager:
    """Manages active WebSocket connections and Redis Pub/Sub event distribution."""

    def __init__(self, redis_url: Optional[str] = None) -> None:
        self._redis_url: str = redis_url or settings.REDIS_URL
        self._connections: Dict[str, List[WebSocket]] = {}
        self._user_roles: Dict[str, str] = {}
        self._redis: Optional[aioredis.Redis] = None
        self._pubsub: Optional[Any] = None
        self._listener_task: Optional[asyncio.Task] = None
        self._running: bool = False

    async def connect(self, ws: WebSocket, user_id: str, role: str) -> None:
        await ws.accept()
        uid = str(user_id)
        if uid not in self._connections:
            self._connections[uid] = []
        if ws not in self._connections[uid]:
            self._connections[uid].append(ws)
        self._user_roles[uid] = role
        logger.info("WebSocket connected user_id=%s role=%s", uid, role)

    def disconnect(self, ws: WebSocket, user_id: str) -> None:
        uid = str(user_id)
        sockets = self._connections.get(uid)
        if not sockets:
            return
        if ws in sockets:
            sockets.remove(ws)
        if not sockets:
            self._connections.pop(uid, None)
            role = self._user_roles.pop(uid, None)
        else:
            role = self._user_roles.get(uid)
        logger.info("WebSocket disconnected user_id=%s role=%s", uid, role)

    async def dispatch_local_event(self, event: dict) -> None:
        event_name = event.get("event")
        if not event_name:
            return

        payload = event.get("payload")
        if payload is None:
            payload = {}

        target_user_ids = {str(u) for u in (event.get("target_user_ids") or [])}
        target_roles = set(event.get("target_roles") or [])
        excluded_user_ids = set(event.get("excluded_user_ids") or [])
        frame = {"event": event_name, "payload": payload}

        targets: List[tuple[str, WebSocket]] = []
        for uid, sockets in list(self._connections.items()):
            if uid in excluded_user_ids:
                continue
            role = self._user_roles.get(uid)
            if uid in target_user_ids or (role is not None and role in target_roles):
                for ws in list(sockets):
                    targets.append((uid, ws))

        if not targets:
            return

        results = await asyncio.gather(
            *(asyncio.wait_for(ws.send_json(frame), timeout=5.0) for _, ws in targets),
            return_exceptions=True,
        )

        for (uid, ws), result in zip(targets, results):
            if isinstance(result, Exception):
                logger.warning(
                    "WebSocket send failed; dropping connection user_id=%s event=%s error=%s",
                    uid,
                    event_name,
                    type(result).__name__,
                )
                self.disconnect(ws, uid)

    async def publish_event(
        self,
        event_type: str,
        target_user_ids: Optional[List[str]] = None,
        target_roles: Optional[List[str]] = None,
        payload: Optional[dict] = None,
        excluded_user_ids: Optional[List[str]] = None,
    ) -> None:
        event = {
            "event": event_type,
            "target_user_ids": [str(u) for u in (target_user_ids or [])],
            "target_roles": list(target_roles or []),
            "payload": payload if payload is not None else {},
        }
        if excluded_user_ids:
            event["excluded_user_ids"] = excluded_user_ids

        if self._redis is not None:
            try:
                await self._redis.publish(
                    CONSULTATION_EVENTS_CHANNEL,
                    json.dumps(event, default=str),
                )
                return
            except Exception as exc:
                logger.warning(
                    "Redis publish failed for event=%s error=%s; falling back to local dispatch",
                    event_type,
                    type(exc).__name__,
                )
        else:
            logger.warning(
                "Redis client unavailable for event=%s; falling back to local dispatch",
                event_type,
            )

        await self.dispatch_local_event(event)

    async def _connect_pubsub(self) -> None:
        redis_client = aioredis.from_url(self._redis_url, decode_responses=True)
        try:
            await redis_client.ping()
            pubsub = redis_client.pubsub()
            await pubsub.subscribe(CONSULTATION_EVENTS_CHANNEL)
        except Exception:
            try:
                await redis_client.aclose()
            except Exception:
                pass
            raise
        self._redis = redis_client
        self._pubsub = pubsub

    async def _close_redis_resources(self) -> None:
        if self._pubsub is not None:
            try:
                await self._pubsub.unsubscribe(CONSULTATION_EVENTS_CHANNEL)
            except Exception:
                pass
            try:
                await self._pubsub.aclose()
            except Exception:
                pass
            self._pubsub = None

        if self._redis is not None:
            try:
                await self._redis.aclose()
            except Exception:
                pass
            self._redis = None

    async def start_listener(self) -> None:
        if self._listener_task is not None and not self._listener_task.done():
            return

        try:
            await self._connect_pubsub()
        except Exception as exc:
            logger.warning(
                "Redis Pub/Sub listener startup failed error=%s; running in local-only WS mode",
                type(exc).__name__,
            )
            await self._close_redis_resources()
            return

        self._running = True
        self._listener_task = asyncio.create_task(self._listen_loop())
        logger.info("Redis Pub/Sub listener started channel=%s", CONSULTATION_EVENTS_CHANNEL)

    async def _listen_loop(self) -> None:
        backoff = 1.0
        while self._running:
            try:
                if self._pubsub is None:
                    await self._connect_pubsub()

                message = await self._pubsub.get_message(
                    ignore_subscribe_messages=True,
                    timeout=1.0,
                )
                backoff = 1.0

                if message and message.get("type") == "message":
                    raw_data = message.get("data")
                    if isinstance(raw_data, str):
                        try:
                            event = json.loads(raw_data)
                        except json.JSONDecodeError as exc:
                            logger.warning(
                                "Invalid JSON in Redis Pub/Sub message error=%s",
                                type(exc).__name__,
                            )
                            continue
                        if isinstance(event, dict):
                            await self.dispatch_local_event(event)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning(
                    "Redis Pub/Sub listener error=%s; reconnecting in %.1fs",
                    type(exc).__name__,
                    backoff,
                )
                await self._close_redis_resources()
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2.0, 30.0)

    async def stop_listener(self) -> None:
        self._running = False
        if self._listener_task is not None:
            self._listener_task.cancel()
            try:
                await self._listener_task
            except asyncio.CancelledError:
                pass
            self._listener_task = None

        await self._close_redis_resources()


ws_manager = ConsultationWSManager()
