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
        frame = {"event": event_name, "payload": payload}

        targets: List[tuple[str, WebSocket]] = []
        for uid, sockets in list(self._connections.items()):
            role = self._user_roles.get(uid)
            if uid in target_user_ids or (role is not None and role in target_roles):
                for ws in list(sockets):
                    targets.append((uid, ws))

        for uid, ws in targets:
            try:
                await ws.send_json(frame)
            except Exception as exc:
                logger.warning(
                    "WebSocket send failed; dropping connection user_id=%s event=%s error=%s",
                    uid,
                    event_name,
                    type(exc).__name__,
                )
                self.disconnect(ws, uid)

    async def publish_event(
        self,
        event_type: str,
        target_user_ids: Optional[List[str]] = None,
        target_roles: Optional[List[str]] = None,
        payload: Optional[dict] = None,
    ) -> None:
        event = {
            "event": event_type,
            "target_user_ids": [str(u) for u in (target_user_ids or [])],
            "target_roles": list(target_roles or []),
            "payload": payload if payload is not None else {},
        }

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

    async def start_listener(self) -> None:
        if self._listener_task is not None and not self._listener_task.done():
            return

        redis_client: Optional[aioredis.Redis] = None
        pubsub: Optional[Any] = None
        try:
            redis_client = aioredis.from_url(self._redis_url, decode_responses=True)
            await redis_client.ping()
            pubsub = redis_client.pubsub()
            await pubsub.subscribe(CONSULTATION_EVENTS_CHANNEL)
        except Exception as exc:
            logger.warning(
                "Redis Pub/Sub listener startup failed error=%s; running in local-only WS mode",
                type(exc).__name__,
            )
            if pubsub is not None:
                try:
                    await pubsub.aclose()
                except Exception:
                    pass
            if redis_client is not None:
                try:
                    await redis_client.aclose()
                except Exception:
                    pass
            self._redis = None
            self._pubsub = None
            return

        self._redis = redis_client
        self._pubsub = pubsub
        self._listener_task = asyncio.create_task(self._listen_loop())
        logger.info("Redis Pub/Sub listener started channel=%s", CONSULTATION_EVENTS_CHANNEL)

    async def _listen_loop(self) -> None:
        while self._pubsub is not None:
            try:
                message = await self._pubsub.get_message(
                    ignore_subscribe_messages=True,
                    timeout=1.0,
                )
                if message and message.get("type") == "message":
                    raw_data = message.get("data")
                    if isinstance(raw_data, str):
                        event = json.loads(raw_data)
                        await self.dispatch_local_event(event)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning(
                    "Redis Pub/Sub listener error=%s",
                    type(exc).__name__,
                )
                await asyncio.sleep(0.5)

    async def stop_listener(self) -> None:
        if self._listener_task is not None:
            self._listener_task.cancel()
            try:
                await self._listener_task
            except asyncio.CancelledError:
                pass
            self._listener_task = None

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


ws_manager = ConsultationWSManager()
