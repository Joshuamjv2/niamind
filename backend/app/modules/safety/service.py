"""Blocking someone, reporting something, and the team's list of reports.

- A block works both ways and nobody is told. It ends a friendship, drops friend requests both ways and
  cancels letters still on their way. Unblocking doesn't bring any of that back.
- A report hides the thing for the reporter at once, and for nobody else: only a keeper of its space or the
  team takes it down. "Someone may be in danger" emails the team.
- Keepers see reports about posts and comments in their own space (not danger ones), never who sent them.
- The team sees everything, including who reported, so it can reach out.
"""

import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.mail_look import Button, app_url, write
from app.mailer import Mail
from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.models import FriendRequest, Friendship, Letter, LetterLink
from app.modules.emojis import service as emojis
from app.modules.emojis.models import Emoji
from app.modules.posts import files
from app.modules.posts.models import Comment, Post
from app.modules.rooms.models import RoomMessage
from app.modules.safety import copies
from app.modules.safety.models import TEAM_ONLY, Block, Report
from app.modules.safety.schemas import ReportGroupOut, ReportIn
from app.modules.spaces.models import Space, SpaceKeeper, SpaceMember
from app.modules.updates import service as updates
from app.modules.voice import service as voice_notes

# danger first, then the rest in the order they're offered
ORDER = {"danger": 0, "underage": 1, "unkind": 2, "sexual": 3, "spam": 4, "other": 5}
LABEL = {
    "unkind": "Unkind or bullying",
    "sexual": "Sexual or unwanted",
    "spam": "Spam or selling",
    "danger": "Someone may be in danger",
    "underage": "Seems under 18",
    "other": "Something else",
}


def _now() -> datetime:
    return datetime.now(UTC)


# ---------- blocks ----------


async def block(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> None:
    if me == other:
        raise AppError("self", "That is you.", 422)
    if await db.get(User, other) is None:
        raise not_found("We could not find that person.")
    await db.execute(insert(Block).values(blocker_id=me, blocked_id=other).on_conflict_do_nothing())
    a, b = sorted((me, other))
    await db.execute(delete(Friendship).where(Friendship.user_a == a, Friendship.user_b == b))
    both_ways = or_(
        and_(FriendRequest.from_id == me, FriendRequest.to_id == other),
        and_(FriendRequest.from_id == other, FriendRequest.to_id == me),
    )
    await db.execute(delete(FriendRequest).where(both_ways))
    # letters still on their way, either way, never arrive
    gone = await db.scalars(
        delete(Letter)
        .where(
            or_(
                and_(Letter.from_id == me, Letter.to_id == other),
                and_(Letter.from_id == other, Letter.to_id == me),
            ),
            Letter.deliver_at > _now(),
            Letter.returned_at.is_(None),
        )
        .returning(Letter.id)
    )
    await updates.forget_letters(db, [str(i) for i in gone])
    await db.commit()


async def unblock(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> None:
    await db.execute(delete(Block).where(Block.blocker_id == me, Block.blocked_id == other))
    await db.commit()


async def blocked(db: AsyncSession, me: uuid.UUID) -> list[PersonOut]:
    """The people you blocked, most recent first. (Not the ones who blocked you: you're never told.)"""
    ids = list(
        await db.scalars(
            select(Block.blocked_id).where(Block.blocker_id == me).order_by(Block.created_at.desc())
        )
    )
    people = await people_by_id(db, set(ids))
    return [people[i] for i in ids if i in people]


# ---------- reports ----------


async def _what(
    db: AsyncSession, me: uuid.UUID, kind: str, target: uuid.UUID
) -> tuple[uuid.UUID, str, str, uuid.UUID | None]:
    """Who it's about, a copy of what it says, and where. Only things you can see now can be reported."""
    # imported here: posts and circle import this module's rules, so the services load on first use
    from app.modules.circle import service as circle
    from app.modules.posts import service as posts
    from app.modules.rooms import service as rooms

    gone = not_found("That isn't there any more.")
    if kind == "post":
        # one a friend sent you counts too, even from a space you aren't in
        post = await posts.sent_to(db, me, target) or (await posts._visible_post(db, me, target))[0]
        space = await db.get(Space, post.space_id)
        words = post.text or str((post.list or {}).get("title", "")) or "(a photo or recording)"
        return post.author_id, words, space.title if space else "", post.space_id
    if kind == "comment":
        c = await db.get(Comment, target)
        if c is None:
            raise gone
        post, _ = await posts._visible_post(db, me, c.post_id)
        space = await db.get(Space, post.space_id)
        where = f"A comment in {space.title}" if space else "A comment"
        return c.author_id, c.text, where, post.space_id
    if kind == "message":
        m = await db.get(RoomMessage, target)
        if m is None:
            raise gone
        room = await rooms._room(db, me, m.room_id)
        if not await rooms._let_in(db, room, me):  # a private room they have no code for
            raise gone
        return m.author_id, m.text or "(a voice note)", f"Room: {room.title}", None
    if kind == "letter":
        lt = await db.get(Letter, target)
        if lt is None or lt.to_id != me or lt.deliver_at > _now():
            raise gone
        return lt.from_id, lt.body, "A letter", None
    if kind == "emoji":
        e = await db.get(Emoji, target)
        if e is None:
            raise gone
        return e.maker_id, f":{e.name}~{e.code}:", "", None
    card = await circle.person(db, me, target)  # someone you can see
    return target, card.person.name, "A person", None


async def report(db: AsyncSession, me: uuid.UUID, body: ReportIn) -> bool:
    """Returns whether the team should be emailed now (the first report that someone may be in danger)."""
    subject, excerpt, place, space_id = await _what(db, me, body.kind, body.id)
    if subject == me:
        raise AppError("own", "That's yours.", 422)
    once = select(Report.id).where(
        Report.reporter_id == me, Report.kind == body.kind, Report.target_id == body.id
    )
    if await db.scalar(once) is not None:  # you already reported it
        return False
    kept, made = await copies.keep(db, body.kind, body.id)
    added = await db.execute(
        insert(Report)
        .values(
            reporter_id=me,
            kind=body.kind,
            target_id=body.id,
            subject_id=subject,
            space_id=space_id,
            reason=body.reason,
            note=body.note,
            excerpt=excerpt[:2000],
            place=place[:200],
            copies=kept,
        )
        .on_conflict_do_nothing()
        .returning(Report.id)
    )
    if added.scalar_one_or_none() is None:  # two quick taps
        await db.commit()
        if made:
            await voice_notes.forget(copies.keys(kept))
        return False
    await db.commit()
    return body.reason == "danger"


async def team_emails(db: AsyncSession) -> list[str]:
    return list(
        await db.scalars(
            select(User.email).where(User.is_staff.is_(True), User.status == UserStatus.ACTIVE)
        )
    )


def danger_mail(to: str) -> Mail:
    """Says only that a report is waiting: what it's about stays in the app."""
    return write(
        to,
        "Niamind: someone may be in danger",
        "Someone may be in danger",
        "Someone on Niamind reported that a person may be in danger.",
        Button("Open the Team page", app_url("/team")),
    )


async def open_reports(db: AsyncSession, space_id: uuid.UUID | None = None) -> list[ReportGroupOut]:
    """Open reports, one entry per reported thing: danger first, then the most reported, then the oldest.

    The team (no space): everything, with who reported. A space's keepers: posts and comments in it, nothing
    TEAM_ONLY, and never who reported.
    """
    q = select(Report).where(Report.status == "open")
    if space_id is not None:
        q = q.where(Report.space_id == space_id, Report.reason.not_in(TEAM_ONLY))
    rows = list(await db.scalars(q.order_by(Report.created_at).limit(1000)))
    out = await _grouped(db, rows, team=space_id is None)
    out.sort(key=lambda g: (not g.danger, not g.from_keeper, -g.count, g.first_at))
    return out


async def _still_there(
    db: AsyncSession, groups: dict[tuple[str, uuid.UUID], list[Report]]
) -> dict[str, set[uuid.UUID]]:
    """Which of these their own writer hasn't deleted. (Room messages go with the room; letters can't be taken back.)"""
    out: dict[str, set[uuid.UUID]] = {}
    for kind, col in (("post", Post.id), ("comment", Comment.id), ("emoji", Emoji.id)):
        ids = [t for k, t in groups if k == kind]
        if ids:
            out[kind] = set(await db.scalars(select(col).where(col.in_(ids))))
    return out


async def _grouped(db: AsyncSession, rows: list[Report], team: bool) -> list[ReportGroupOut]:
    """Reports, one entry per reported thing (rows oldest first)."""
    groups: dict[tuple[str, uuid.UUID], list[Report]] = defaultdict(list)
    for r in rows:
        groups[(r.kind, r.target_id)].append(r)
    wanted = {r.subject_id for r in rows if r.subject_id}
    if team:
        wanted |= {r.reporter_id for r in rows if r.reporter_id}
    people = await people_by_id(db, wanted)
    held_posts = set(
        await db.scalars(
            select(Post.id).where(Post.id.in_([t for k, t in groups if k == "post"]), Post.held)
        )
    )
    held_comments = set(
        await db.scalars(
            select(Comment.id).where(
                Comment.id.in_([t for k, t in groups if k == "comment"]), Comment.held
            )
        )
    )
    there = await _still_there(db, groups)
    keeps = await _keeps(db, rows) if team else {}
    out = []
    for (kind, target), rs in groups.items():
        reasons = sorted({r.reason for r in rs}, key=ORDER.__getitem__)
        latest = rs[-1]
        gone = kind in there and target not in there[kind]
        sound, pictures = copies.shown(rs) if team or not gone else (None, [])
        out.append(
            ReportGroupOut(
                kind=kind,
                id=target,
                reasons=[LABEL[x] for x in reasons],
                danger="danger" in reasons,
                count=len(rs),
                excerpt=latest.excerpt,
                voice=sound,
                pictures=pictures,
                gone=gone and latest.status == "open",
                place=latest.place,
                person=people.get(latest.subject_id) if latest.subject_id else None,
                notes=[r.note for r in rs if r.note][:5],
                reporters=[
                    people[r.reporter_id] for r in rs if r.reporter_id and r.reporter_id in people
                ]
                if team
                else None,
                held=target in held_posts or target in held_comments,
                from_keeper=any(_by_keeper(r, keeps) for r in rs),
                first_at=rs[0].created_at,
            )
        )
    return out


HANDLED_FOR = timedelta(days=60)


async def handled_reports(db: AsyncSession) -> list[ReportGroupOut]:
    """For the team: what was decided in the last 60 days, newest first, with what can still be undone."""
    rows = list(
        await db.scalars(
            select(Report)
            .where(Report.status != "open", Report.handled_at >= _now() - HANDLED_FOR)
            .order_by(Report.created_at)
            .limit(1000)
        )
    )
    out = await _grouped(db, rows, team=True)
    last: dict[tuple[str, uuid.UUID], Report] = {}
    for r in rows:
        k = (r.kind, r.target_id)
        if k not in last or (r.handled_at or r.created_at) > (
            last[k].handled_at or last[k].created_at
        ):
            last[k] = r
    taken_posts = set(
        await db.scalars(
            select(Post.id).where(
                Post.id.in_([t for k, t in last if k == "post"]), Post.removed_at.is_not(None)
            )
        )
    )
    taken_comments = set(
        await db.scalars(
            select(Comment.id).where(
                Comment.id.in_([t for k, t in last if k == "comment"]),
                Comment.removed_at.is_not(None),
            )
        )
    )
    suspended = set(
        await db.scalars(
            select(User.id).where(
                User.id.in_([r.subject_id for r in last.values() if r.subject_id]),
                User.status == UserStatus.SUSPENDED,
            )
        )
    )
    for g in out:
        r = last[(g.kind, g.id)]
        g.status, g.handled_at = r.status, r.handled_at
        if r.status == "removed" and (g.id in taken_posts or g.id in taken_comments):
            g.undo = "put_back"
        elif r.status == "suspended" and r.subject_id in suspended:
            g.undo = "lift"
    out.sort(key=lambda g: g.handled_at or g.first_at, reverse=True)
    return out


async def _keeps(db: AsyncSession, rows: list[Report]) -> dict[str, set[uuid.UUID]]:
    """For keeper priority: the spaces each reporter looks after, and the spaces each reported person is in."""
    reporters = {r.reporter_id for r in rows if r.reporter_id}
    subjects = {r.subject_id for r in rows if r.subject_id}
    out: dict[str, set[uuid.UUID]] = defaultdict(set)
    for space_id, uid in await db.execute(
        select(SpaceKeeper.space_id, SpaceKeeper.user_id).where(SpaceKeeper.user_id.in_(reporters))
    ):
        out[f"k{uid}"].add(space_id)
    for space_id, starter in await db.execute(
        select(Space.id, Space.created_by).where(Space.created_by.in_(reporters))
    ):
        out[f"k{starter}"].add(space_id)
    for space_id, uid in await db.execute(
        select(SpaceMember.space_id, SpaceMember.user_id).where(SpaceMember.user_id.in_(subjects))
    ):
        out[f"m{uid}"].add(space_id)
    return out


def _by_keeper(r: Report, keeps: dict[str, set[uuid.UUID]]) -> bool:
    mine = keeps.get(f"k{r.reporter_id}", set())
    if r.space_id is not None and r.space_id in mine:
        return True
    return bool(r.subject_id and mine & keeps.get(f"m{r.subject_id}", set()))


async def _close(
    db: AsyncSession, kind: str, target: uuid.UUID, status: str, space_id: uuid.UUID | None = None
) -> list[Report]:
    q = select(Report).where(
        Report.kind == kind, Report.target_id == target, Report.status == "open"
    )
    if space_id is not None:  # a keeper acts only on their own space's reports
        q = q.where(Report.space_id == space_id, Report.reason.not_in(TEAM_ONLY))
    rs = list(await db.scalars(q))
    if not rs:
        raise not_found("That report has already been dealt with.")
    for r in rs:
        r.status = status
        r.handled_at = _now()
    for reporter in {
        r.reporter_id for r in rs if r.reporter_id
    }:  # never what was decided, only that someone looked
        updates.tell(db, reporter, "report_handled")
    return rs


async def remove(
    db: AsyncSession, kind: str, target: uuid.UUID, space_id: uuid.UUID | None = None
) -> None:
    """Take the reported thing down for everyone. Posts and comments (with their replies) are only hidden at
    first, so the team can put them back
    (a post's photos and recording stop opening at once); the nightly tidy-up deletes them after KEEP_REMOVED."""
    await _close(db, kind, target, "removed", space_id)
    now = _now()
    if kind == "post":
        await db.execute(update(Post).where(Post.id == target).values(removed_at=now))
    elif kind == "comment":
        await db.execute(
            update(Comment)
            .where(or_(Comment.id == target, Comment.parent_id == target))
            .where(Comment.removed_at.is_(None))
            .values(removed_at=now)
        )
    elif kind == "message":
        await _delete_message(db, target)
    elif kind == "letter":
        await db.execute(delete(Letter).where(Letter.id == target))
        await db.execute(delete(LetterLink).where(LetterLink.id == target))
    elif kind == "emoji":
        await emojis.delete_for_all(db, target)  # from every library and message, picture too
    else:
        raise AppError("not_removable", "A person can't be removed. Suspend them instead.", 422)
    await db.commit()
    if kind == "post":
        await files.match(db, target)


async def _delete_message(db: AsyncSession, target: uuid.UUID) -> None:
    voice = await db.scalar(
        delete(RoomMessage).where(RoomMessage.id == target).returning(RoomMessage.voice)
    )
    await db.commit()
    if voice and voice.get("key"):
        await voice_notes.forget([voice["key"]])


async def wipe(db: AsyncSession, kind: str, target: uuid.UUID) -> None:
    """Taken down with nothing left to put back, our copies too: for what nobody should be holding."""
    mine = (Report.kind == kind, Report.target_id == target)
    statuses = set(await db.scalars(select(Report.status).where(*mine)))
    if not statuses:
        raise not_found("That report isn't there any more.")
    if "open" in statuses:
        await remove(db, kind, target)
    if kind == "post":
        from app.modules.posts import service as posts

        await posts.remove_for_team(db, target)
        await db.commit()
    elif kind == "comment":
        await db.execute(delete(Comment).where(Comment.id == target))
        await db.commit()
    elif kind == "message":
        await _delete_message(db, target)
    elif kind == "letter":
        await db.execute(delete(Letter).where(Letter.id == target))
        await db.execute(delete(LetterLink).where(LetterLink.id == target))
        await db.commit()
    elif kind == "emoji":
        await emojis.delete_for_all(db, target)
    await copies.wipe(db, kind, target)


async def keep(
    db: AsyncSession, kind: str, target: uuid.UUID, space_id: uuid.UUID | None = None
) -> None:
    """Nothing wrong after all: close the reports (and put it back if it was ever held)."""
    await _close(db, kind, target, "kept", space_id)
    if kind == "post":
        await db.execute(update(Post).where(Post.id == target).values(held=False))
    elif kind == "comment":
        await db.execute(update(Comment).where(Comment.id == target).values(held=False))
    await db.commit()


KEEP_REMOVED = timedelta(days=30)


async def put_back(db: AsyncSession, kind: str, target: uuid.UUID) -> None:
    """Undo a removal: the post or comment (with the replies taken down with it) is back as it was."""
    taken = await db.scalar(
        select(Report.id).where(
            Report.kind == kind, Report.target_id == target, Report.status == "removed"
        )
    )
    if kind == "post":
        post = await db.get(Post, target)
        if taken is None or post is None or post.removed_at is None:
            raise not_found("That can't be put back any more.")
        post.removed_at = None
        updates.tell(db, post.author_id, "post_back", post=str(post.id))
    elif kind == "comment":
        c = await db.get(Comment, target)
        if taken is None or c is None or c.removed_at is None:
            raise not_found("That can't be put back any more.")
        await db.execute(
            update(Comment)
            .where(or_(Comment.id == target, Comment.parent_id == target))
            .where(Comment.removed_at == c.removed_at)
            .values(removed_at=None)
        )
        updates.tell(db, c.author_id, "comment_back", post=str(c.post_id))
    else:
        raise not_found("That can't be put back.")
    await db.execute(
        update(Report)
        .where(Report.kind == kind, Report.target_id == target, Report.status == "removed")
        .values(status="kept", handled_at=_now())
    )
    await db.commit()
    if kind == "post":
        await files.match(db, target)


async def lift(db: AsyncSession, kind: str, target: uuid.UUID) -> None:
    """Undo a suspension: they can sign in again, with everything of theirs where they left it."""
    rs = list(
        await db.scalars(
            select(Report).where(
                Report.kind == kind, Report.target_id == target, Report.status == "suspended"
            )
        )
    )
    who = rs[0].subject_id if rs else None
    user = await db.get(User, who) if who else None
    if user is None or user.status != UserStatus.SUSPENDED:
        raise not_found("They aren't suspended any more.")
    user.status = UserStatus.ACTIVE
    for r in rs:
        r.status, r.handled_at = "kept", _now()
    await db.commit()


async def sweep_removed(db: AsyncSession) -> int:
    """Delete for good what the team took down more than KEEP_REMOVED ago."""
    from app.modules.posts import service as posts

    before = _now() - KEEP_REMOVED
    ids = list(await db.scalars(select(Post.id).where(Post.removed_at < before)))
    for pid in ids:
        await posts.remove_for_team(db, pid)
    gone = await db.execute(delete(Comment).where(Comment.removed_at < before))
    await db.commit()
    return len(ids) + int(getattr(gone, "rowcount", 0) or 0)


async def suspend(db: AsyncSession, kind: str, target: uuid.UUID, by: uuid.UUID) -> None:
    """Sign the person out everywhere and keep them out. The thing itself stays held for now."""
    rs = await _close(db, kind, target, "suspended")
    who = rs[0].subject_id
    if who is None:
        raise not_found("That person isn't here any more.")
    user = await db.get(User, who)
    if user is None:
        raise not_found("That person isn't here any more.")
    if user.is_staff or who == by:
        raise AppError("staff", "Someone on the team can't be suspended from here.", 422)
    user.status = UserStatus.SUSPENDED
    user.token_version += 1
    await db.commit()


def reach_out_mail(to: str, name: str) -> Mail:
    """A gentle note from the team to someone others were worried about. The words are a draft for Josh."""
    first = name.split(" ")[0] if name else "there"
    return write(
        to,
        "Checking in from Niamind",
        "Checking in",
        "Someone on Niamind was thinking of you and wanted to make sure you're okay. "
        "You don't have to reply, but we're here if you'd like to.",
        "If you're in danger right now, please call 999 or 112, or go to the nearest hospital.",
        "Take care.",
        hi=first,
        sign="The Niamind team",
    )


async def reach_out(db: AsyncSession, kind: str, target: uuid.UUID) -> Mail | None:
    """Close a danger report with a kind email to the person. Returns the email to send."""
    rs = await _close(db, kind, target, "reached")
    who = rs[0].subject_id
    user = await db.get(User, who) if who else None
    await db.commit()
    if user is None or user.status != UserStatus.ACTIVE:
        return None
    return reach_out_mail(user.email, user.display_name)
