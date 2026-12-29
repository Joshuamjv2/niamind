import secrets
import uuid
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict, not_found
from app.modules.accounts.models import User
from app.modules.emojis.models import Emoji, EmojiName, SavedEmoji
from app.modules.emojis.schemas import EmojiOut, LibraryOut
from app.modules.emojis.words import TOKEN, is_usual, tidy_name
from app.modules.media import service as media
from app.modules.media.models import Media
from app.modules.safety.models import Report
from app.modules.updates import service as updates

MOST = 50
MOST_NAMES = 200
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"  # none that look alike


def _gone() -> AppError:
    return not_found("That emoji isn’t there any more.")


def _out(e: Emoji, m: Media, me: uuid.UUID, saved: str | None) -> EmojiOut | None:
    copies = media.to_out(m).variants
    if not copies:
        return None
    return EmojiOut(
        id=e.id,
        code=e.code,
        name=saved or e.name,
        url=copies[0].url,
        mine=e.maker_id == me,
        saved=saved is not None,
    )


def _not_reported(me: uuid.UUID) -> ColumnElement[bool]:
    """One you reported is hidden for you, unless the team found nothing wrong."""
    return ~exists().where(
        Report.reporter_id == me,
        Report.kind == "emoji",
        Report.target_id == Emoji.id,
        Report.status != "kept",
    )


async def library(db: AsyncSession, me: uuid.UUID) -> LibraryOut:
    rows = await db.execute(
        select(Emoji, Media, SavedEmoji.name)
        .join(SavedEmoji, SavedEmoji.emoji_id == Emoji.id)
        .join(Media, Media.id == Emoji.media_id)
        .where(SavedEmoji.user_id == me, _not_reported(me))
        .order_by(SavedEmoji.created_at.desc())
    )
    names = await db.execute(select(EmojiName.emoji, EmojiName.name).where(EmojiName.user_id == me))
    return LibraryOut(
        emojis=[o for e, m, name in rows if (o := _out(e, m, me, name))],
        names=dict(names.tuples().all()),
        most=MOST,
    )


async def look_up(db: AsyncSession, me: uuid.UUID, codes: list[str]) -> list[EmojiOut]:
    """The pictures for codes seen in messages. One that's gone is left out."""
    rows = await db.execute(
        select(Emoji, Media, SavedEmoji.name)
        .join(Media, Media.id == Emoji.media_id)
        .outerjoin(SavedEmoji, (SavedEmoji.emoji_id == Emoji.id) & (SavedEmoji.user_id == me))
        .where(Emoji.code.in_(codes), _not_reported(me))
    )
    return [o for e, m, name in rows if (o := _out(e, m, me, name))]


async def pictures_in(db: AsyncSession, text: str) -> list[EmojiOut]:
    """The ones in these words, for a reader with no account."""
    codes = list({m[2] for m in TOKEN.finditer(text)})
    return await look_up(db, uuid.UUID(int=0), codes) if codes else []


async def _by_code(db: AsyncSession, code: str) -> Emoji:
    e = await db.scalar(select(Emoji).where(Emoji.code == code))
    if e is None:
        raise _gone()
    return e


async def _room_for_one(db: AsyncSession, me: uuid.UUID) -> None:
    # one at a time for each person, so two taps at once can't go over
    await db.scalar(select(User.id).where(User.id == me).with_for_update())
    have = await db.scalar(
        select(func.count()).select_from(SavedEmoji).where(SavedEmoji.user_id == me)
    )
    if (have or 0) >= MOST:
        raise conflict("library_full", f"You have {MOST} emojis. Remove one first.")


async def _free_name(db: AsyncSession, me: uuid.UUID, name: str) -> str:
    """The name, or name-2, name-3… if this library already has it."""
    taken = set(await db.scalars(select(SavedEmoji.name).where(SavedEmoji.user_id == me)))
    n, out = 2, name
    while out in taken:
        tail = f"-{n}"
        out, n = name[: 24 - len(tail)].rstrip("-") + tail, n + 1
    return out


async def _one(db: AsyncSession, me: uuid.UUID, code: str) -> EmojiOut:
    found = await look_up(db, me, [code])
    if not found:
        raise _gone()
    return found[0]


async def make(db: AsyncSession, me: uuid.UUID, media_id: uuid.UUID, name: str) -> EmojiOut:
    await _room_for_one(db, me)
    name = await _free_name(db, me, name)
    await media.attach(db, me, [media_id], emoji=True, limit=1)
    e = Emoji(
        code="".join(secrets.choice(LETTERS) for _ in range(6)),
        maker_id=me,
        media_id=media_id,
        name=name,
    )
    db.add(e)
    await db.flush()
    db.add(SavedEmoji(user_id=me, emoji_id=e.id, name=name))
    await db.commit()
    return await _one(db, me, e.code)


async def save(db: AsyncSession, me: uuid.UUID, code: str) -> EmojiOut:
    """Put one someone used into your own library."""
    e = await _by_code(db, code)
    if await db.get(SavedEmoji, (me, e.id)) is None:
        await _room_for_one(db, me)
        # the check again, now nobody else is adding for this person: a second tap changes nothing
        await db.execute(
            insert(SavedEmoji)
            .values(user_id=me, emoji_id=e.id, name=await _free_name(db, me, e.name))
            .on_conflict_do_nothing()
        )
        await db.commit()
    return await _one(db, me, code)


async def rename(db: AsyncSession, me: uuid.UUID, code: str, name: str) -> EmojiOut:
    """Your own name for one in your library. Nobody else's changes."""
    e = await _by_code(db, code)
    s = await db.get(SavedEmoji, (me, e.id))
    if s is None:
        raise _gone()
    s.name = name
    try:
        await db.commit()
    except IntegrityError as err:
        await db.rollback()
        raise conflict("name_taken", "You already have an emoji with that name.") from err
    return await _one(db, me, code)


async def remove(db: AsyncSession, me: uuid.UUID, code: str) -> None:
    """Out of your library. One you made is deleted, picture and all, wherever it was used."""
    e = await _by_code(db, code)
    if e.maker_id == me:
        await delete_for_all(db, e.id)
        return
    await db.execute(
        delete(SavedEmoji).where(SavedEmoji.user_id == me, SavedEmoji.emoji_id == e.id)
    )
    await db.commit()


async def delete_for_all(db: AsyncSession, emoji_id: uuid.UUID) -> None:
    """The emoji, from every library, and its picture. Messages keep only its name."""
    e = await db.get(Emoji, emoji_id)
    if e is None:
        return
    m = await db.get(Media, e.media_id)
    await updates.forget_emoji(db, e.code)
    await db.delete(e)
    if m is not None:
        # attached to nothing now: if deleting the files fails, the tidy-up tries again
        m.in_emoji, m.updated_at = False, datetime.now(UTC)
    await db.commit()
    if m is not None:
        await media.purge_rows(db, [m])


async def name_usual(db: AsyncSession, me: uuid.UUID, emoji: str, name: str) -> None:
    """Your own name for one of the usual emojis; empty puts its usual name back."""
    emoji, name = emoji.strip(), tidy_name(name)
    if not is_usual(emoji):
        raise AppError("not_an_emoji", "That isn’t an emoji.", 422)
    if not name:
        await db.execute(delete(EmojiName).where(EmojiName.user_id == me, EmojiName.emoji == emoji))
        await db.commit()
        return
    if await db.get(EmojiName, (me, emoji)) is None:
        have = await db.scalar(
            select(func.count()).select_from(EmojiName).where(EmojiName.user_id == me)
        )
        if (have or 0) >= MOST_NAMES:
            raise conflict("too_many_names", "That is plenty of names. Clear one first.")
    q = insert(EmojiName).values(user_id=me, emoji=emoji, name=name)
    await db.execute(
        q.on_conflict_do_update(index_elements=["user_id", "emoji"], set_={"name": name})
    )
    await db.commit()
