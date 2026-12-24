"""Two safety nets for the whole API: one address, and one person whatever their address, cannot send an unreasonable
number of requests (somebody's script copying everything their account can see, say)."""

from fastapi import Depends, Request

from app.config import get_settings
from app.modules.accounts.deps import Client
from app.redis import Cache
from app.security import ratelimit
from app.security.tokens import InvalidToken, decode_access_token


async def api_limit(request: Request, client: Client, redis: Cache) -> None:
    await ratelimit.enforce(
        redis, f"rl:api:{client.ip}", get_settings().api_requests_per_minute, 60
    )
    kind, _, token = request.headers.get("authorization", "").partition(" ")
    if kind.lower() != "bearer":
        return
    try:
        who = decode_access_token(token).user_id
    except InvalidToken:
        return  # the request itself will say so
    await ratelimit.enforce(redis, f"rl:me:{who}", get_settings().person_requests_per_minute, 60)


Limited = [Depends(api_limit)]
