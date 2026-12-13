import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from redis.asyncio import Redis
from sqlalchemy import text

from app.modules.accounts.deps import Session
from app.redis import get_redis

router = APIRouter(tags=["health"])
log = logging.getLogger(__name__)


@router.get("/healthz")
async def liveness() -> dict[str, str]:
    """Is the process up? Used by the container health check. Touches nothing else."""
    return {"status": "ok"}


@router.get("/readyz")
async def readiness(
    response: Response, db: Session, redis: Annotated[Redis, Depends(get_redis)]
) -> dict[str, str]:
    """Can it do real work? Checks the database and Redis."""
    checks = {"database": "ok", "redis": "ok"}
    try:
        await db.execute(text("select 1"))
    except Exception:
        log.exception("readiness: database check failed")
        checks["database"] = "down"
    try:
        await redis.ping()
    except Exception:
        log.exception("readiness: redis check failed")
        checks["redis"] = "down"
    if "down" in checks.values():
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return checks
