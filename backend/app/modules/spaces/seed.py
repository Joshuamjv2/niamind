"""Seed data for spaces. Safe to run any number of times."""

from typing import Any, cast

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.ids import uuid7
from app.modules.spaces.models import Space

# (slug, title, initial, colour, about, status). Forming spaces open by themselves at SPACE_MIN_MEMBERS.
SPACES = [
    (
        "night-owls",
        "Night owls",
        "N",
        "#CBEAE4",
        "For the hours when everyone else is asleep. Talk, or just keep each other company.",
        "open",
    ),
    (
        "starting-something",
        "Starting something",
        "S",
        "#E4DDF5",
        "New jobs, new projects, new habits. Share the first steps.",
        "open",
    ),
    (
        "missing-someone",
        "Missing someone",
        "M",
        "#F3E6CF",
        "For the people we miss, near and far.",
        "open",
    ),
    (
        "work-life",
        "Work life",
        "W",
        "#FFF1C7",
        "The job, the commute, the wins and the long days.",
        "open",
    ),
    (
        "slow-walks",
        "Slow walks",
        "S",
        "#D8ECF7",
        "Walking slowly and noticing things. Photos welcome.",
        "open",
    ),
    (
        "small-gardens",
        "Small gardens",
        "G",
        "#CBEAE4",
        "Small gardens, pots on windowsills, things that grow.",
        "open",
    ),
    (
        "making-things",
        "Making things",
        "M",
        "#FBD8C4",
        "Making things for no reason other than making them.",
        "open",
    ),
    ("tired-parents", "Tired parents", "T", "#E4DDF5", "Tired parents, honest about it.", "open"),
    ("animals", "Animals", "A", "#F3E6CF", "Pets, strays and the animals we love.", "open"),
    (
        "new-city",
        "New city",
        "N",
        "#D8ECF7",
        "New city, new everything. Finding your feet.",
        "open",
    ),
    (
        "money-talk",
        "Money talk",
        "M",
        "#CBEAE4",
        "Rent, savings, side hustles and everything in between.",
        "open",
    ),
    (
        "faith-and-doubt",
        "Faith and doubt",
        "F",
        "#F3E6CF",
        "Believing, not believing, and everything between.",
        "open",
    ),
    (
        "slow-mornings",
        "Slow mornings",
        "S",
        "#FFF1C7",
        "Coffee, quiet, and easing into the day.",
        "forming",
    ),
    (
        "learning-to-cook",
        "Learning to cook",
        "L",
        "#E4DDF5",
        "Burnt rice, first recipes, and what you made tonight.",
        "forming",
    ),
    (
        "rest-days",
        "Rest days",
        "R",
        "#FBD8C4",
        "Doing nothing on purpose, and enjoying it.",
        "forming",
    ),
    (
        "far-from-home",
        "Far from home",
        "F",
        "#D8ECF7",
        "Living away from where you grew up.",
        "forming",
    ),
]


async def seed_spaces(db: AsyncSession) -> int:
    """Insert missing spaces and fill empty descriptions; never overwrites edits. Returns rows added or filled."""
    added = 0
    for order, (slug, title, initial, colour, about, status) in enumerate(SPACES):
        result = cast(
            "CursorResult[Any]",
            await db.execute(
                insert(Space)
                .values(
                    id=uuid7(),
                    slug=slug,
                    title=title,
                    initial=initial,
                    colour=colour,
                    about=about,
                    status=status,
                    sort_order=order,
                )
                # never overwrite edits, but fill in a description the earlier seed did not have
                .on_conflict_do_update(
                    index_elements=["slug"], set_={"about": about}, where=Space.about == ""
                )
            ),
        )
        added += result.rowcount or 0
    await db.commit()
    # what the starter spaces are about (topics arrive with the spaces)
    from app.modules.topics.seed import seed_topics

    await seed_topics(db)
    return added
