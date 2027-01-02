"""The circle (friends) and letters.

- You can ask someone to be friends only if you are both in an open space. If they already asked you, you are friends.
- Declining is silent: the request just goes away.
- Letters go only to friends, cost one stamp, and arrive at the next post (never instantly).
- Stamps: a fresh set every week, from Monday 00:00 in your own time zone.
- A reader can send a letter back unread; the writer sees it came back.
"""

import uuid
from datetime import UTC, datetime, time, timedelta, tzinfo
from typing import Literal

from sqlalchemy import ColumnElement, and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, forbidden, not_found
from app.modules.accounts.models import Profile, User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.models import FriendRequest, Friendship, Letter, LetterLink
from app.modules.circle.schemas import (
    CircleOut,
    LetterIn,
    LetterOut,
    PersonCardOut,
    Relation,
    RequestOut,
    SpaceRefOut,
    StampsOut,
)
from app.modules.push import service as push
from app.modules.safety.rules import apart_ids, kept_apart, leaving
from app.modules.spaces.models import Space, SpaceMember
from app.modules.updates import service as updates
from app.search import closeness, matches
from app.timezones import zone as _tz


def _now() -> datetime:
    return datetime.now(UTC)


def _pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if a < b else (b, a)


async def friend_ids(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    rows = await db.execute(
        select(Friendship.user_a, Friendship.user_b).where(
            or_(Friendship.user_a == user_id, Friendship.user_b == user_id),
            Friendship.user_a.not_in(leaving()),
            Friendship.user_b.not_in(leaving()),
        )
    )
    return [b if a == user_id else a for a, b in rows.all()]


async def are_friends(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> bool:
    x, y = _pair(a, b)
    if await db.get(Friendship, (x, y)) is None:
        return False
    return await db.scalar(leaving().where(User.id.in_((a, b))).limit(1)) is None


async def shared_space_refs(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> list[SpaceRefOut]:
    """The open spaces both are in, by name."""
    mine = select(SpaceMember.space_id).where(SpaceMember.user_id == a)
    q = (
        select(Space.slug, Space.title)
        .join(SpaceMember, SpaceMember.space_id == Space.id)
        .where(SpaceMember.user_id == b, Space.status == "open", Space.id.in_(mine))
        .order_by(Space.title)
    )
    return [SpaceRefOut(slug=slug, title=title) for slug, title in (await db.execute(q)).all()]


async def shared_spaces(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> list[str]:
    return [s.title for s in await shared_space_refs(db, a, b)]


async def _request_between(db: AsyncSession, frm: uuid.UUID, to: uuid.UUID) -> FriendRequest | None:
    q = select(FriendRequest).where(FriendRequest.from_id == frm, FriendRequest.to_id == to)
    return (await db.execute(q)).scalar_one_or_none()


async def _relation(
    db: AsyncSession, me: uuid.UUID, other: uuid.UUID
) -> tuple[Relation, FriendRequest | None]:
    if me == other:
        return "me", None
    if await are_friends(db, me, other):
        return "friends", None
    if await _request_between(db, me, other):
        return "asked", None
    theirs = await _request_between(db, other, me)
    if theirs:
        return "asking", theirs
    return "none", None


async def circle(db: AsyncSession, user_id: uuid.UUID) -> CircleOut:
    friends = await friend_ids(db, user_id)
    incoming = list(
        (
            await db.scalars(
                select(FriendRequest)
                .where(FriendRequest.to_id == user_id)
                .order_by(FriendRequest.created_at)
            )
        ).all()
    )
    sent = list(await db.scalars(select(FriendRequest).where(FriendRequest.from_id == user_id)))
    outgoing = [r.to_id for r in sent]
    apart = await apart_ids(db, user_id)
    people = await people_by_id(db, {*friends, *outgoing, *(r.from_id for r in incoming)} - apart)
    return CircleOut(
        friends=sorted((people[f] for f in friends if f in people), key=lambda p: p.name.lower()),
        requests=[
            RequestOut(
                id=r.id,
                person=people[r.from_id],
                via=r.via,
                spaces=await shared_space_refs(db, user_id, r.from_id),
                by_letter=r.by_letter,
            )
            for r in incoming
            if r.from_id in people
        ],
        asked=[people[u] for u in outgoing if u in people],
        write_back=[r.to_id for r in sent if r.by_letter and r.to_id in people],
    )


async def person(
    db: AsyncSession, me: uuid.UUID, other: uuid.UUID, *, owner: bool = False
) -> PersonCardOut:
    """Someone you can see: you share a space, you are friends, or one of you asked. Niamind's owner sees anyone,
    with their email."""
    people = await people_by_id(db, {other})
    if other not in people or (other != me and other in await apart_ids(db, me)):
        raise not_found("We could not find that person.")
    relation, req = await _relation(db, me, other)
    shared = await shared_spaces(db, me, other) if relation != "me" else []
    if relation == "none" and not shared and not owner:
        raise not_found("We could not find that person.")
    prof = await db.get(Profile, other)
    return PersonCardOut(
        person=people[other],
        relation=relation,
        request_id=req.id if req else None,
        shared=shared,
        bio=prof.bio if prof else "",
        link=prof.link if prof else "",
        email=await db.scalar(select(User.email).where(User.id == other)) if owner else None,
    )


async def _befriend(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> None:
    x, y = _pair(a, b)
    await db.execute(insert(Friendship).values(user_a=x, user_b=y).on_conflict_do_nothing())
    await db.execute(
        delete(FriendRequest).where(
            or_(
                and_(FriendRequest.from_id == a, FriendRequest.to_id == b),
                and_(FriendRequest.from_id == b, FriendRequest.to_id == a),
            )
        )
    )
    # what they wrote back while they waited goes with the next post
    for lt in await db.scalars(select(Letter).where(_held_between(a, b)).with_for_update()):
        to = await db.get(User, lt.to_id)
        lt.held, lt.deliver_at = False, next_post(_now(), _tz(to.timezone if to else None))
        await _will_land(db, lt)


# a letter that waits for a yes: far enough away that nothing thinks it has arrived
HELD = timedelta(days=3650)


def _held_between(a: uuid.UUID, b: uuid.UUID) -> ColumnElement[bool]:
    return and_(
        Letter.held,
        or_(
            and_(Letter.from_id == a, Letter.to_id == b),
            and_(Letter.from_id == b, Letter.to_id == a),
        ),
    )


async def ask(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> Relation:
    relation, theirs = await _relation(db, me, other)
    if relation == "me":
        raise AppError("self", "That is you.", 422)
    if relation in ("friends", "asked"):
        return relation
    if other in await apart_ids(db, me):
        raise not_found("We could not find that person.")
    if theirs is not None:  # they asked first: that is a yes both ways
        await _befriend(db, me, other)
        await _said_yes(db, me, other)
        await db.commit()
        return "friends"
    shared = await shared_spaces(db, me, other)
    if not shared:
        raise forbidden("You can ask people you share a space with.")
    new = insert(FriendRequest).values(from_id=me, to_id=other, via=shared[0])
    req = await db.scalar(new.on_conflict_do_nothing().returning(FriendRequest.id))
    if req is None:  # two quick taps: the first one asked
        return "asked"
    asker = await db.get(User, me)
    push.later(db, other, "friend_request", req, asker.display_name if asker else "", _now())
    updates.tell(
        db,
        other,
        "friend_request",
        who=asker.display_name if asker else None,
        by=str(me),
        via=shared[0],
    )
    await db.commit()
    return "asked"


async def accept(db: AsyncSession, me: uuid.UUID, request_id: uuid.UUID) -> None:
    req = await db.get(FriendRequest, request_id)
    if req is None or req.to_id != me:
        raise not_found("That request is not there any more.")
    asker = req.from_id
    await _befriend(db, me, asker)
    await _said_yes(db, me, asker)
    await db.commit()


async def joined_from_letter(db: AsyncSession, me: uuid.UUID, writer: uuid.UUID) -> None:
    """They wrote to you and you came: friends, with nobody left to ask."""
    await _befriend(db, me, writer)
    await _said_yes(db, me, writer, letter="link")


async def _said_yes(
    db: AsyncSession, me: uuid.UUID, asker: uuid.UUID, letter: str | None = None
) -> None:
    """The one who asked (or wrote the letter you came from) hears that you're friends now."""
    who = await db.get(User, me)
    name = who.display_name if who else ""
    push.later(db, asker, "friend_yes", me, name, _now())
    updates.tell(db, asker, "friend_yes", who=name or None, person=str(me), letter=letter)


async def drop_request(db: AsyncSession, me: uuid.UUID, request_id: uuid.UUID) -> None:
    """Decline (if it was to you) or take back (if it was yours). Nobody is told."""
    req = await db.get(FriendRequest, request_id)
    if req is None or me not in (req.to_id, req.from_id):
        raise not_found("That request is not there any more.")
    await _drop(db, req)
    await db.commit()


async def _drop(db: AsyncSession, req: FriendRequest) -> None:
    await db.delete(req)
    await db.execute(delete(Letter).where(_held_between(req.from_id, req.to_id)))


async def take_back(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> None:
    req = await _request_between(db, me, other)
    if req:
        await _drop(db, req)
        await db.commit()


async def unfriend(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> None:
    x, y = _pair(me, other)
    await db.execute(delete(Friendship).where(Friendship.user_a == x, Friendship.user_b == y))
    await db.commit()


# ---------- stamps and the post ----------


def week_start(now: datetime, tz: tzinfo) -> datetime:
    local = now.astimezone(tz)
    monday = (local - timedelta(days=local.weekday())).date()
    return datetime.combine(monday, time(0), tz)


def next_post(now: datetime, tz: tzinfo) -> datetime:
    """The next collection at least half an hour away (letters are slow on purpose)."""
    s = get_settings()
    if s.letters_deliver_now:
        return now
    if s.letter_delay_minutes > 0:
        return now + timedelta(minutes=s.letter_delay_minutes)
    times = sorted(
        time.fromisoformat(t.strip()) for t in s.letter_post_times.split(",") if t.strip()
    )
    earliest = now + timedelta(minutes=30)
    day = earliest.astimezone(tz).date()
    for d in range(3):
        for t in times:
            at = datetime.combine(day + timedelta(days=d), t, tz)
            if at >= earliest:
                return at.astimezone(UTC)
    return earliest  # pragma: no cover - only with no post times configured


async def stamps(db: AsyncSession, user: User) -> StampsOut:
    now = _now()
    start = week_start(now, _tz(user.timezone))
    used = (
        await db.scalar(
            select(func.count()).where(Letter.from_id == user.id, Letter.created_at >= start)
        )
        or 0
    )
    # one in a link uses a stamp too; once somebody joined from it, it's counted among the letters
    used += (
        await db.scalar(
            select(func.count()).where(
                LetterLink.from_id == user.id,
                LetterLink.created_at >= start,
                LetterLink.taken_at.is_(None),
            )
        )
        or 0
    )
    per_week = get_settings().stamps_per_week
    return StampsOut(
        left=max(0, per_week - used), per_week=per_week, resets_at=start + timedelta(days=7)
    )


# ---------- letters ----------


def _status(letter: Letter, now: datetime) -> Literal["sealed", "held", "delivered", "returned"]:
    if letter.returned_at is not None:
        return "returned"
    if letter.held:
        return "held"
    return "delivered" if letter.deliver_at <= now else "sealed"


async def _outs(db: AsyncSession, me: uuid.UUID, letters: list[Letter]) -> list[LetterOut]:
    now = _now()
    apart = await apart_ids(db, me)
    people = await people_by_id(
        db, {(lt.to_id if lt.from_id == me else lt.from_id) for lt in letters} - apart
    )
    out = []
    for lt in letters:
        mine = lt.from_id == me
        other = lt.to_id if mine else lt.from_id
        if other not in people:
            continue
        out.append(
            LetterOut(
                id=lt.id,
                dir="out" if mine else "in",
                person=people[other],
                body=lt.body,
                paper=lt.paper,
                style=lt.style,
                signature=lt.signature,
                deliver_at=lt.deliver_at,
                status=_status(lt, now),
                opened=True if mine else lt.opened_at is not None,
            )
        )
    return out


def _visible(me: uuid.UUID, now: datetime) -> ColumnElement[bool]:
    """To you once it has arrived (and you did not send it back). From you only while it is on its way,
    or if it came back: once a letter arrives it is the other person's, and leaves your side."""
    return or_(
        and_(Letter.from_id == me, or_(Letter.deliver_at > now, Letter.returned_at.is_not(None))),
        and_(Letter.to_id == me, Letter.deliver_at <= now, Letter.returned_at.is_(None)),
    )


async def letters(db: AsyncSession, me: uuid.UUID) -> list[LetterOut]:
    now = _now()
    q = select(Letter).where(_visible(me, now)).order_by(Letter.deliver_at.desc()).limit(200)
    return await _outs(db, me, list((await db.scalars(q)).all()))


async def _letter(db: AsyncSession, me: uuid.UUID, letter_id: uuid.UUID) -> Letter:
    lt = (
        await db.execute(select(Letter).where(Letter.id == letter_id, _visible(me, _now())))
    ).scalar_one_or_none()
    if lt is None:
        raise not_found("This letter is not here any more.")
    return lt


async def letter(db: AsyncSession, me: uuid.UUID, letter_id: uuid.UUID) -> LetterOut:
    (out,) = await _outs(db, me, [await _letter(db, me, letter_id)])
    return out


async def _received(db: AsyncSession, me: uuid.UUID, letter_id: uuid.UUID) -> Letter:
    lt = await _letter(db, me, letter_id)
    if lt.to_id != me:
        raise forbidden("Only the person it was written to can do that.")
    return lt


async def mark_opened(db: AsyncSession, me: uuid.UUID, letter_id: uuid.UUID) -> None:
    lt = await _received(db, me, letter_id)
    if lt.opened_at is None:
        lt.opened_at = _now()
    await db.commit()


async def send(db: AsyncSession, user: User, body: LetterIn) -> Letter:
    # lock the writer's row so two letters sent at once cannot share a stamp
    await db.execute(select(User.id).where(User.id == user.id).with_for_update())
    held = not await are_friends(db, user.id, body.to)
    if held:
        # they joined from this person's letter and write back: one, which waits for the yes
        asked = await _request_between(db, user.id, body.to)
        if asked is None or not asked.by_letter:
            raise AppError("not_friends", "Letters go only to friends.", 403)
        if await db.scalar(select(Letter.id).where(_held_between(user.id, body.to))):
            raise AppError("one_waiting", "Your first letter is still waiting for their yes.", 409)
    if (await stamps(db, user)).left < 1:
        raise AppError("no_stamps", "You are out of stamps this week.", 409)
    now = _now()
    to = await db.get(User, body.to)
    lt = Letter(
        from_id=user.id,
        to_id=body.to,
        body=body.body,
        paper=body.paper,
        style=body.style,
        signature=body.signature,
        created_at=now,
        deliver_at=now + HELD if held else next_post(now, _tz(to.timezone if to else None)),
        held=held,
    )
    db.add(lt)
    await db.flush()
    if not held:
        await _will_land(db, lt)
    await db.commit()
    return lt


async def _will_land(db: AsyncSession, lt: Letter) -> None:
    """Nobody hears anything until it lands: then their bell, their phone, and the writer's bell."""
    writer, reader = await db.get(User, lt.from_id), await db.get(User, lt.to_id)
    if writer is None or reader is None:
        return
    updates.tell(
        db, reader.id, "letter", at=lt.deliver_at, who=writer.display_name, letter=str(lt.id)
    )
    push.later(db, reader.id, "letter", lt.id, writer.display_name, lt.deliver_at)
    updates.tell(
        db,
        writer.id,
        "letter_arrived",
        at=lt.deliver_at,
        who=reader.display_name,
        letter=str(lt.id),
    )


async def find_people(db: AsyncSession, user_id: uuid.UUID, q: str) -> list[PersonOut]:
    """People you can find by name or handle: your friends, and people in the open spaces you're in.
    Nobody else: a search never turns up a stranger."""
    t = q.strip().lstrip("@")
    if not t:
        return []
    mine = (
        select(SpaceMember.space_id)
        .join(Space, Space.id == SpaceMember.space_id)
        .where(SpaceMember.user_id == user_id, Space.status == "open")
    )
    shares = select(SpaceMember.user_id).where(SpaceMember.space_id.in_(mine))
    friends = (
        select(Friendship.user_b)
        .where(Friendship.user_a == user_id)
        .union(select(Friendship.user_a).where(Friendship.user_b == user_id))
    )
    ids = list(
        await db.scalars(
            select(User.id)
            .where(
                User.id != user_id,
                User.status == "active",
                or_(User.id.in_(shares), User.id.in_(friends)),
                ~kept_apart(user_id, User.id),
                matches(t, User.display_name, User.handle),
            )
            .order_by(closeness(t, User.display_name, User.handle).desc(), User.display_name)
            .limit(20)
        )
    )
    people = await people_by_id(db, set(ids))
    return [people[i] for i in ids if i in people]


async def closest_friends(db: AsyncSession, user_id: uuid.UUID, limit: int = 6) -> list[PersonOut]:
    """Your friends, the ones you've been in touch with most lately first: letters between you, comments
    on each other's posts, and hearts, over the last 90 days. Friends you haven't been in touch with
    still come after, by name. Nobody else ever shows here."""
    from app.modules.posts.models import Comment, Post, PostHeart

    friends = set(await friend_ids(db, user_id))
    if not friends:
        return []
    since = datetime.now(UTC) - timedelta(days=90)
    score: dict[uuid.UUID, int] = dict.fromkeys(friends, 0)

    def add(rows: object, weight: int) -> None:
        for other, n in rows:  # type: ignore[attr-defined]
            if other in score:
                score[other] += weight * int(n)

    # letters, either way (3 each)
    other_end = func.coalesce(
        func.nullif(Letter.from_id, user_id), func.nullif(Letter.to_id, user_id)
    )
    add(
        await db.execute(
            select(other_end, func.count())
            .where(
                or_(Letter.from_id == user_id, Letter.to_id == user_id),
                Letter.created_at >= since,
            )
            .group_by(other_end)
        ),
        3,
    )
    # comments: theirs on your posts, yours on theirs (2 each)
    add(
        await db.execute(
            select(Comment.author_id, func.count())
            .join(Post, Post.id == Comment.post_id)
            .where(
                Post.author_id == user_id,
                Comment.created_at >= since,
                Comment.removed_at.is_(None),
                Post.removed_at.is_(None),
            )
            .group_by(Comment.author_id)
        ),
        2,
    )
    add(
        await db.execute(
            select(Post.author_id, func.count())
            .join(Comment, Comment.post_id == Post.id)
            .where(
                Comment.author_id == user_id,
                Comment.created_at >= since,
                Comment.removed_at.is_(None),
                Post.removed_at.is_(None),
            )
            .group_by(Post.author_id)
        ),
        2,
    )
    # hearts: theirs on your posts, yours on theirs (1 each)
    add(
        await db.execute(
            select(PostHeart.user_id, func.count())
            .join(Post, Post.id == PostHeart.post_id)
            .where(
                Post.author_id == user_id,
                PostHeart.created_at >= since,
                Post.removed_at.is_(None),
            )
            .group_by(PostHeart.user_id)
        ),
        1,
    )
    add(
        await db.execute(
            select(Post.author_id, func.count())
            .join(PostHeart, PostHeart.post_id == Post.id)
            .where(PostHeart.user_id == user_id, PostHeart.created_at >= since)
            .group_by(Post.author_id)
        ),
        1,
    )
    people = await people_by_id(db, friends)
    ranked = sorted(people.items(), key=lambda kv: (-score.get(kv[0], 0), kv[1].name.lower()))
    return [p for _, p in ranked[:limit]]
