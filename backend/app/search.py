from typing import Any

from sqlalchemy import ColumnElement, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession


def like_safe(text: str) -> str:
    """Search words taken literally: % and _ (and the escape itself) match only themselves in a LIKE."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# how close a misspelling may be (0 to 1): "kampla" finds "Kampala", "nite owls" finds "Night owls"
CLOSE_ENOUGH = 0.45


def matches(t: str, *cols: Any) -> ColumnElement[bool]:
    """The words appear as typed, or something close to them does (pg_trgm), in any of these columns.
    Short searches (under 4 letters) only match as typed: there is too little to go on."""
    like = f"%{like_safe(t)}%"
    exact = [c.ilike(like, escape="\\") for c in cols]
    if len(t) < 4:
        return or_(*exact)
    return or_(*exact, *[func.word_similarity(t, c) >= CLOSE_ENOUGH for c in cols])


async def forgive(db: AsyncSession) -> None:
    """How close is close enough for `indexed`, for the rest of this transaction."""
    await db.execute(
        select(
            func.set_config("pg_trgm.word_similarity_threshold", str(CLOSE_ENOUGH), True),
            # planned for these words each time: a plan for any words would read every post
            func.set_config("plan_cache_mode", "force_custom_plan", True),
        )
    )


def indexed(t: str, col: Any) -> ColumnElement[bool]:
    """The same as `matches` for one column, asked so that its trigram index can answer. After `forgive`."""
    like = col.ilike(f"%{like_safe(t)}%", escape="\\")
    return like if len(t) < 4 else or_(like, literal(t).op("<%", is_comparison=True)(col))


def closeness(t: str, *cols: Any) -> ColumnElement[float]:
    """For ordering: the best match first (an exact match of the words scores 1)."""
    return func.greatest(*[func.coalesce(func.word_similarity(t, c), 0) for c in cols])
