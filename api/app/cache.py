import json
import time
from typing import Any

import redis

from .config import settings

TTL_SECONDS = 24 * 60 * 60  # route data changes only when a new GTFS feed is loaded
RETRY_AFTER = 30  # seconds to skip Redis after a failure, so an outage never slows requests

_client = redis.Redis.from_url(
    settings.redis_url, socket_timeout=0.2, socket_connect_timeout=0.2, decode_responses=True
)
_down_until = 0.0


def cache_get(key: str) -> Any | None:
    global _down_until
    if time.monotonic() < _down_until:
        return None
    try:
        raw = _client.get(key)
    except redis.RedisError:
        _down_until = time.monotonic() + RETRY_AFTER
        return None
    return json.loads(raw) if raw is not None else None


def cache_set(key: str, value: Any) -> None:
    global _down_until
    if time.monotonic() < _down_until:
        return
    try:
        _client.set(key, json.dumps(value, ensure_ascii=False), ex=TTL_SECONDS)
    except redis.RedisError:
        _down_until = time.monotonic() + RETRY_AFTER
