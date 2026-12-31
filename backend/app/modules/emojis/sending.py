"""Sending an emoji to a friend. Only to people in your circle, any emoji you can see, once per friend and emoji. It
waits quietly under their bell, with a way to add it to theirs. Deleted by its maker, it goes from there too.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import forbidden
from app.modules.accounts.models import User
from app.modules.circle.service import friend_ids
from app.modules.emojis.models import EmojiSend
from app.modules.emojis.service import _by_code, _one, look_up
from app.modules.updates import service as updates


async def send(db: AsyncSession, me: User, code: str, to: set[uuid.UUID]) -> None:
    one = await _one(db, me.id, code)
    if not to <= set(await friend_ids(db, me.id)):
        raise forbidden("You can send emojis to people in your circle.")
    rows = [{"emoji_id": one.id, "from_id": me.id, "to_id": t} for t in to]
    q = insert(EmojiSend).values(rows).on_conflict_do_nothing().returning(EmojiSend.to_id)
    for t in list(await db.scalars(q)):
        if await look_up(db, t, [code]):  # not one they reported
            updates.tell(
                db, t, "emoji_sent", who=me.display_name, by=str(me.id), emoji=code, name=one.name
            )
    await db.commit()


async def sent_by_me(db: AsyncSession, me: uuid.UUID, code: str) -> list[uuid.UUID]:
    e = await _by_code(db, code)
    q = select(EmojiSend.to_id).where(EmojiSend.emoji_id == e.id, EmojiSend.from_id == me)
    return list(await db.scalars(q))
