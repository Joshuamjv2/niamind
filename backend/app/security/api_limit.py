"""A safety net for the whole API: one address cannot send an unreasonable number of requests."""

from fastapi import Depends

from app.config import get_settings
from app.modules.accounts.deps import Client
from app.redis import Cache
from app.security import ratelimit


async def api_limit(client: Client, redis: Cache) -> None:
    await ratelimit.enforce(
        redis, f"rl:api:{client.ip}", get_settings().api_requests_per_minute, 60
    )


Limited = [Depends(api_limit)]
