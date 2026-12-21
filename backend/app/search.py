from typing import Any

from sqlalchemy import ColumnElement, func, or_


def like_safe(text: str) -> str:
    """Search words taken literally: % and _ (and the escape itself) match only themselves in a LIKE."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# how close a misspelling may be (0 to 1): "kampla" finds "Kampala", "nite owls" finds "Night owls"
CLOSE_ENOUGH = 0.45


def matches(t: str, *cols: Any) -> ColumnElement[bool]:
    """The words appear as typed, or something close to them does (pg_trgm), in any of these columns.
    Very short searches (under 3 letters) only match as typed: there is too little to go on."""
    like = f"%{like_safe(t)}%"
    exact = [c.ilike(like, escape="\\") for c in cols]
    if len(t) < 3:
        return or_(*exact)
    return or_(*exact, *[func.word_similarity(t, c) >= CLOSE_ENOUGH for c in cols])


def closeness(t: str, *cols: Any) -> ColumnElement[float]:
    """For ordering: the best match first (an exact match of the words scores 1)."""
    return func.greatest(*[func.coalesce(func.word_similarity(t, c), 0) for c in cols])
