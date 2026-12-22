"""The porch and the account that hosts it. Safe to run any number of times."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.ids import uuid7
from app.modules.accounts.models import User
from app.modules.rooms.models import Room, RoomHost

TEAM_HANDLE = "niamind"
TEAM_EMAIL = "team@niamind.com"  # ours: whoever gets its mail can choose its password


async def seed_porch(db: AsyncSession) -> bool:
    """Returns True if the porch was created this time."""
    await db.execute(
        insert(User)
        .values(id=uuid7(), email=TEAM_EMAIL, handle=TEAM_HANDLE, display_name="Niamind team")
        .on_conflict_do_nothing()
    )
    team = await db.scalar(select(User.id).where(User.handle == TEAM_HANDLE))
    porch = await db.scalar(select(Room.id).where(Room.porch))
    made = porch is None
    if porch is None:
        porch = uuid7()
        db.add(
            Room(
                id=porch,
                porch=True,
                title="The porch",
                topic="Drop in, say hi, leave whenever you like",
                cap=20,
            )
        )
        await db.flush()
    if team is not None:
        await db.execute(
            insert(RoomHost).values(room_id=porch, user_id=team).on_conflict_do_nothing()
        )
    await db.commit()
    return made
