"""What broke: written down, shown to the team, and emailed to them.

- Something new is emailed within a few minutes. While it carries on, one summary an hour at most.
- "Fixed" takes it off the list. If it happens again it comes back, as new.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, delete, func, literal, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.errors import not_found
from app.mail_look import Box, Button, app_url, write
from app.mailer import Mail, Mailer
from app.modules.accounts.models import User, UserStatus
from app.modules.problems.catch import Seen, catcher
from app.modules.problems.models import Problem
from app.timezones import zone

log = logging.getLogger("niamind.problems")

SETTLE = timedelta(minutes=2)  # a new problem rarely comes alone: wait a moment and send one email
BETWEEN_NEW = timedelta(minutes=10)
BETWEEN_SUMMARIES = timedelta(hours=1)
KEEP_FOR = timedelta(days=90)
SHOW_FIXED = timedelta(days=30)
NEW_FROM_APPS = 20  # different problems an hour: anyone can send these, so there's a ceiling


async def write_down(db: AsyncSession, seen: list[Seen]) -> None:
    for s in sorted(seen, key=lambda x: x.print):  # always the same order: no two writers in a knot
        new = insert(Problem).values(
            print=s.print,
            source=s.source,
            title=s.title,
            place=s.place,
            detail=s.detail,
            times=s.times,
            since=s.first,
            last_at=s.last,
        )
        again = Problem.fixed_at.is_not(None)
        await db.execute(
            new.on_conflict_do_update(
                index_elements=[Problem.print],
                set_={
                    "title": new.excluded.title,
                    "place": new.excluded.place,
                    "detail": new.excluded.detail,
                    "times": case(
                        (again, new.excluded.times), else_=Problem.times + new.excluded.times
                    ),
                    "since": case((again, new.excluded.since), else_=Problem.since),
                    "last_at": func.greatest(Problem.last_at, new.excluded.last_at),
                    "mailed_times": case((again, literal(0)), else_=Problem.mailed_times),
                    "fixed_at": None,
                    "fixed_by": None,
                },
            )
        )
    await db.commit()


async def flush() -> int:
    """Write down what this process has heard. If the database is what's broken, keep it for later."""
    seen = catcher.take()
    if not seen:
        return 0
    try:
        async with SessionLocal() as db:
            await write_down(db, seen)
    except Exception as e:  # noqa: BLE001 - said quietly: logging it as an error would only add to the pile
        for s in seen:
            catcher.add(s)
        log.warning("problems could not be written down yet: %s", type(e).__name__)
        return 0
    return len(seen)


async def from_app(db: AsyncSession, seen: Seen) -> None:
    """A crash in someone's app. A flood of different ones is somebody playing: past the ceiling, only ones we
    already know are counted."""
    known = await db.scalar(select(Problem.id).where(Problem.print == seen.print))
    if known is None:
        lately = await db.scalar(
            select(func.count())
            .select_from(Problem)
            .where(Problem.source == "app", Problem.since > datetime.now(UTC) - timedelta(hours=1))
        )
        if (lately or 0) >= NEW_FROM_APPS:
            return
    await write_down(db, [seen])


async def listed(db: AsyncSession) -> tuple[list[Problem], list[tuple[Problem, str]]]:
    """To look at, latest first; and fixed in the last month, with who did it."""
    now = datetime.now(UTC)
    todo = await db.scalars(
        select(Problem)
        .where(Problem.fixed_at.is_(None))
        .order_by(Problem.last_at.desc())
        .limit(100)
    )
    fixed = await db.execute(
        select(Problem, User.display_name)
        .outerjoin(User, User.id == Problem.fixed_by)
        .where(Problem.fixed_at > now - SHOW_FIXED)
        .order_by(Problem.fixed_at.desc())
        .limit(30)
    )
    return list(todo), [(p, name or "") for p, name in fixed]


async def fix(db: AsyncSession, problem_id: uuid.UUID, by: uuid.UUID) -> None:
    done = await db.scalar(
        update(Problem)
        .where(Problem.id == problem_id, Problem.fixed_at.is_(None))
        .values(fixed_at=datetime.now(UTC), fixed_by=by)
        .returning(Problem.id)
    )
    if done is None:
        raise not_found("That one is already fixed.")
    await db.commit()


def _since(at: datetime, tz: str) -> str:
    there = at.astimezone(zone(tz))
    today = datetime.now(UTC).astimezone(there.tzinfo).date()
    return f"{there:%H:%M}" if there.date() == today else f"{there.day} {there:%B}"


def problems_mail(to: str, tz: str, problems: list[Problem], new: bool) -> Mail:
    first = problems[0].title
    more = len(problems) - 5
    return write(
        to,
        f"Niamind: {first[0].lower() if first[1:2].islower() else first[0]}{first[1:]}"
        if len(problems) == 1
        else f"Niamind: {len(problems)} problems",
        "Something broke" if new else "Still happening",
        *(
            Box(
                p.title,
                " · ".join(
                    x
                    for x in (
                        p.place,
                        f"Once, {_since(p.since, tz)}"
                        if p.times == 1
                        else f"{p.times} times since {_since(p.since, tz)}",
                    )
                    if x
                ),
            )
            for p in problems[:5]
        ),
        *([f"And {more} more."] if more > 0 else []),
        *(["If it carries on, you’ll get one summary an hour."] if new else []),
        Button("See it" if len(problems) == 1 else "See them", app_url("/team")),
    )


async def tell_team(db: AsyncSession, mailer: Mailer, now: datetime | None = None) -> bool | None:
    """Email the team if it's time to. None: nothing to say; False: it's time, but no email would go."""
    now = now or datetime.now(UTC)
    news = list(
        await db.scalars(
            select(Problem)
            .where(Problem.fixed_at.is_(None), Problem.times > Problem.mailed_times)
            .order_by(Problem.last_at.desc())
            .with_for_update(skip_locked=True)
        )
    )
    fresh = [p for p in news if not p.mailed_times]
    last = await db.scalar(select(func.max(Problem.mailed_at)))
    if fresh:
        due = min(p.since for p in fresh) <= now - SETTLE and (
            last is None or last <= now - BETWEEN_NEW
        )
    else:
        due = bool(news) and (last is None or last <= now - BETWEEN_SUMMARIES)
    if not due:
        return None
    team = await db.execute(
        select(User.email, User.timezone).where(
            User.is_staff.is_(True), User.status == UserStatus.ACTIVE
        )
    )
    went = False
    for email, tz in team:
        try:
            await mailer.send(
                problems_mail(
                    email, tz, [*fresh, *(p for p in news if p.mailed_times)], bool(fresh)
                )
            )
            went = True
        except Exception:
            log.exception("the team could not be emailed about a problem")
    if went:
        for p in news:
            p.mailed_times, p.mailed_at = p.times, now
    await db.commit()
    return went


async def sweep(db: AsyncSession) -> int:
    """Forget what hasn't happened for three months."""
    gone = await db.execute(delete(Problem).where(Problem.last_at < datetime.now(UTC) - KEEP_FOR))
    await db.commit()
    return gone.rowcount or 0  # type: ignore[attr-defined]
