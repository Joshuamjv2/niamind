"""The lock someone puts on their own journal. It's theirs to choose: four characters or more, easy to remember.

Short words are easy to guess, so guesses run out quickly. Forgotten: their Niamind password or an emailed code
takes the lock off, and nothing in the journal is lost.
"""

import hashlib
import secrets
import uuid

from fastapi import Request
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.modules.accounts import service as accounts
from app.modules.accounts.models import ChallengePurpose, User
from app.modules.journal.models import Journal
from app.modules.journal.schemas import ForgotIn
from app.security import passwords, ratelimit

AWAY = 30 * 60  # seconds without asking for anything, after which it's closed again
GUESSES, GUESS_WINDOW = 8, 15 * 60
HEADER = "x-journal-key"


def locked() -> AppError:
    return AppError("journal_locked", "Your journal is locked.", 423)


async def mine(db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> Journal:
    """Their journal, made if it isn't there yet. `lock`: one writer at a time."""
    q = select(Journal).where(Journal.user_id == user_id)
    j = await db.scalar(q.with_for_update() if lock else q)
    if j is None:
        await db.execute(insert(Journal).values(user_id=user_id).on_conflict_do_nothing())
        j = (await db.scalars(q.with_for_update() if lock else q)).one()
    return j


def _at(user_id: uuid.UUID, key: str) -> str:
    return f"journal:open:{user_id}:{hashlib.sha256(key.encode()).hexdigest()}"


async def is_open(redis: Redis, j: Journal, request: Request) -> bool:
    if j.lock_hash is None:
        return True
    key = request.headers.get(HEADER)
    if not key or len(key) > 100:
        return False
    at = _at(j.user_id, key)
    try:
        if await redis.get(at) != str(j.lock_no):
            return False
        await redis.expire(at, AWAY)
    except RedisError:
        return False  # can't tell: stay closed
    return True


async def _key(redis: Redis, j: Journal) -> str:
    key = secrets.token_urlsafe(32)
    await redis.set(_at(j.user_id, key), str(j.lock_no), ex=AWAY)
    return key


async def open_it(db: AsyncSession, redis: Redis, user: User, word: str) -> str:
    j = await mine(db, user.id)
    if j.lock_hash is None:
        return await _key(redis, j)
    guesses = f"rl:journal-open:{user.id}"
    await ratelimit.ensure_below(redis, guesses, GUESSES)
    if not await passwords.verify_password(j.lock_hash, word):
        await ratelimit.record_failure(redis, guesses, GUESS_WINDOW)
        raise AppError("wrong_word", "That isn't it.", 422)
    await ratelimit.clear(redis, guesses)
    return await _key(redis, j)


async def put_on(db: AsyncSession, redis: Redis, user: User, word: str) -> str:
    """A first lock, or another one. It stays open here, and closes everywhere else."""
    hashed = await passwords.hash_password(word)
    j = await mine(db, user.id, lock=True)
    j.lock_hash = hashed
    j.lock_no += 1
    await db.commit()
    return await _key(redis, j)


async def take_off(db: AsyncSession, user_id: uuid.UUID) -> None:
    j = await mine(db, user_id, lock=True)
    j.lock_hash = None
    j.lock_no += 1
    await db.commit()


async def forgot(db: AsyncSession, redis: Redis, user: User, body: ForgotIn) -> None:
    if body.password:
        await accounts.check_password(user, body.password, redis)
    elif body.code:
        await accounts._consume_code(db, user.email, ChallengePurpose.JOURNAL_LOCK, body.code)
    else:
        raise AppError("code_invalid", "That did not work. Try again.", 400)
    await take_off(db, user.id)
    await ratelimit.clear(redis, f"rl:journal-open:{user.id}")
