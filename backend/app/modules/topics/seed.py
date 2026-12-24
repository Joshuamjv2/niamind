"""The starter list of topics, and what the starter spaces are about. The migration that added topics carries
the same list for servers that already had spaces; this keeps new databases (and tests) the same."""

from sqlalchemy import exists, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.ids import uuid7
from app.modules.spaces.models import Space
from app.modules.topics.models import SpaceTopic, Topic

# (slug, name), in the order they're offered: interests first, then how people are doing
TOPICS: list[tuple[str, str]] = [
    ("reading", "Reading & books"),
    ("drawing", "Drawing & art"),
    ("walking", "Walks & the city"),
    ("making", "Making things"),
    ("writing", "Writing"),
    ("music", "Music"),
    ("cooking", "Cooking & food"),
    ("nature", "Nature & gardening"),
    ("moving", "Moving & fitness"),
    ("animals", "Animals"),
    ("faith", "Faith"),
    ("parenting", "Parenting"),
    ("studying", "Studying"),
    ("work", "Work & money"),
    ("new-place", "New in town"),
    ("sleep", "Late nights & sleep"),
    ("worry", "Worry & overthinking"),
    ("low", "Feeling low"),
    ("alone", "Feeling alone"),
    ("missing", "Missing someone"),
    ("slowing", "Slowing down"),
    ("recovery", "Recovery"),
]

# the second group: what's going on in someone's life
LIFE = {s for s, _ in TOPICS[TOPICS.index(("parenting", "Parenting")) :]}

# what each starter space is about
STARTER: dict[str, list[str]] = {
    "night-owls": ["sleep", "alone"],
    "starting-something": ["work", "making"],
    "missing-someone": ["missing"],
    "work-life": ["work"],
    "slow-walks": ["walking", "slowing"],
    "small-gardens": ["nature"],
    "making-things": ["making", "drawing"],
    "new-city": ["new-place", "walking"],
    "money-talk": ["work"],
    "faith-and-doubt": ["faith"],
    "slow-mornings": ["slowing", "sleep"],
    "learning-to-cook": ["cooking"],
    "rest-days": ["slowing"],
    "far-from-home": ["new-place", "missing"],
    "tired-parents": ["parenting"],
    "animals": ["animals"],
}


async def seed_topics(db: AsyncSession) -> None:
    """Add missing topics, and topics for starter spaces that have none yet. Never changes the team's edits."""
    for n, (slug, name) in enumerate(TOPICS):
        await db.execute(
            insert(Topic)
            .values(
                id=uuid7(),
                slug=slug,
                name=name,
                position=n,
                kind="life" if slug in LIFE else "enjoy",
            )
            .on_conflict_do_nothing(index_elements=["slug"])
        )
    ids = dict((await db.execute(select(Topic.slug, Topic.id))).all())
    has_topics = exists().where(SpaceTopic.space_id == Space.id)
    bare = dict(
        (
            await db.execute(
                select(Space.slug, Space.id).where(Space.slug.in_(STARTER), ~has_topics)
            )
        ).all()
    )
    for slug, space_id in bare.items():
        for t in STARTER[slug]:
            if t in ids:
                db.add(SpaceTopic(space_id=space_id, topic_id=ids[t]))
    await db.commit()
