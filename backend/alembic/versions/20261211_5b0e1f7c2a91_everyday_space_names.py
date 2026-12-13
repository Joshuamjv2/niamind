"""Everyday names for the seeded spaces.

Spaces are about ordinary life, not about needing help, so a few seeded names and descriptions
change. A row is only touched while it still has the old seeded text, so edits made since are kept.

Revision ID: 5b0e1f7c2a91
Revises: a64af1417e6a
Create Date: 2026-12-11
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "5b0e1f7c2a91"
down_revision: str | Sequence[str] | None = "a64af1417e6a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (old slug, old title, old about) -> (new slug, new title, new initial, new about)
RENAMES = [
    (
        (
            "starting-scared",
            "Starting something, scared",
            "Starting something new and a bit afraid of it. Small steps count here.",
        ),
        (
            "starting-something",
            "Starting something",
            "S",
            "New jobs, new projects, new habits. Share the first steps.",
        ),
    ),
    (
        (
            "work-is-heavy",
            "Work is heavy",
            "When work weighs more than it should. Vent, then breathe.",
        ),
        ("work-life", "Work life", "W", "The job, the commute, the wins and the long days."),
    ),
    (
        ("money-worries", "Money worries", "Talking about money without shame."),
        ("money-talk", "Money talk", "M", "Rent, savings, side hustles and everything in between."),
    ),
    (
        ("heavy-hearts", "Heavy hearts", "For days that feel heavier than usual."),
        (
            "learning-to-cook",
            "Learning to cook",
            "L",
            "Burnt rice, first recipes, and what you made tonight.",
        ),
    ),
    (
        ("running-on-empty", "Running on empty", "Burnout, exhaustion, and getting back slowly."),
        ("rest-days", "Rest days", "R", "Doing nothing on purpose, and enjoying it."),
    ),
]

# slug -> (old about, new about), for spaces that keep their name
ABOUTS = {
    "night-owls": (
        "For the hours when everyone else is asleep. Slow talk, or none.",
        "For the hours when everyone else is asleep. Talk, or just keep each other company.",
    ),
    "missing-someone": (
        "Missing someone. Gentle, always. No advice unless asked.",
        "For the people we miss, near and far.",
    ),
    "animals": ("The animals who keep us going.", "Pets, strays and the animals we love."),
    "slow-mornings": (
        "Coffee, quiet, and starting the day gently.",
        "Coffee, quiet, and easing into the day.",
    ),
}


def _apply(pairs: list[tuple[tuple[str, ...], tuple[str, ...]]]) -> None:
    rename = sa.text(
        "UPDATE spaces SET slug = :new_slug, title = :new_title, initial = :initial, about = :new_about "
        "WHERE slug = :old_slug AND title = :old_title "
        "AND NOT EXISTS (SELECT 1 FROM spaces s2 WHERE s2.slug = :new_slug)"
    )
    for (old_slug, old_title, _old_about), (new_slug, new_title, initial, new_about) in pairs:
        op.execute(
            rename.bindparams(
                old_slug=old_slug,
                old_title=old_title,
                new_slug=new_slug,
                new_title=new_title,
                initial=initial,
                new_about=new_about,
            )
        )


def upgrade() -> None:
    _apply(RENAMES)
    about = sa.text("UPDATE spaces SET about = :new WHERE slug = :slug AND about = :old")
    for slug, (old, new) in ABOUTS.items():
        op.execute(about.bindparams(slug=slug, old=old, new=new))


def downgrade() -> None:
    back = [((new[0], new[1], new[3]), (old[0], old[1], old[1][0], old[2])) for old, new in RENAMES]
    _apply(back)
    about = sa.text("UPDATE spaces SET about = :old WHERE slug = :slug AND about = :new")
    for slug, (old, new) in ABOUTS.items():
        op.execute(about.bindparams(slug=slug, old=old, new=new))
