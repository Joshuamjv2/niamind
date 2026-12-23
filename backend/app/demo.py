"""A small, believable community for trying Niamind locally: people, posts, hearts, comments, friends, letters and
rooms that are on right now. Never for production (the command refuses unless forced).

    python -m app.cli demo                 # the people and their activity
    python -m app.cli demo --with yourhandle   # also give your own account a few friends, a request and a letter

Every demo person can sign in with DEMO_PASSWORD, so you can see both sides of a conversation.
"""

import random
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ids import uuid7
from app.modules.accounts.models import Consent, ConsentKind, Profile, User
from app.modules.circle.models import FriendRequest, Friendship, Letter
from app.modules.posts.models import Comment, Post, PostHeart
from app.modules.rooms.models import Room, RoomHost, RoomMember, RoomMessage
from app.modules.spaces.models import Space, SpaceMember
from app.security import passwords

DEMO_PASSWORD = "slow and steady 2026"
DOMAIN = "demo.niamind.app"

# handle, name, spaces they are in
PEOPLE = [
    ("amara_n", "Amara", ["night-owls", "work-life", "small-gardens", "new-city"]),
    ("brian_ok", "Brian", ["work-life", "starting-something", "money-talk"]),
    ("grace_a", "Grace", ["tired-parents", "night-owls", "faith-and-doubt"]),
    ("joel_m", "Joel", ["slow-walks", "making-things", "starting-something", "night-owls"]),
    ("sarah_nm", "Sarah", ["missing-someone", "slow-walks", "animals"]),
    ("daniel_s", "Daniel", ["work-life", "money-talk", "new-city"]),
    ("esther_ach", "Esther", ["small-gardens", "animals", "tired-parents", "night-owls"]),
    ("kito", "Kito", ["night-owls", "making-things", "missing-someone"]),
    ("ruth_k", "Ruth", ["starting-something", "small-gardens", "work-life"]),
    ("sam_w", "Sam", ["new-city", "slow-walks", "night-owls"]),
    ("nia_t", "Nia", ["faith-and-doubt", "missing-someone", "making-things"]),
    ("pat_o", "Patrick", ["animals", "money-talk", "tired-parents"]),
]

# author, space, kind, text (lists: title|item|item), hours ago
POSTS: list[tuple[str, str, str, str, float]] = [
    (
        "amara_n",
        "night-owls",
        "words",
        "Can't sleep, so I'm sorting my bookshelf by colour. Again.",
        0.4,
    ),
    ("kito", "night-owls", "words", "3 a.m. tea club, anyone? Kettle is on. No need to talk.", 1.2),
    (
        "grace_a",
        "night-owls",
        "words",
        "Baby finally asleep. I am wide awake. Funny how that works.",
        2.5,
    ),
    (
        "sam_w",
        "night-owls",
        "list",
        "Tonight's plan|Finish the book|Tea, not coffee|Phone in the other room",
        5,
    ),
    (
        "brian_ok",
        "work-life",
        "words",
        "Said no to an extra project today. My hands were shaking but I did it.",
        1.5,
    ),
    (
        "daniel_s",
        "work-life",
        "words",
        "Three meetings that could have been one sentence. Going for a walk.",
        3,
    ),
    (
        "ruth_k",
        "work-life",
        "list",
        "Small wins this week|Lunch away from my desk|Asked for help once|Left on time Friday",
        20,
    ),
    (
        "amara_n",
        "work-life",
        "words",
        "New manager starts Monday. Trying not to rehearse every possible conversation.",
        30,
    ),
    (
        "joel_m",
        "starting-something",
        "words",
        "Sent the first email to a possible client. Hit send before I could rewrite it again.",
        2,
    ),
    (
        "ruth_k",
        "starting-something",
        "words",
        "Pitch practice tomorrow. If you hear a scream, it's me.",
        8,
    ),
    (
        "brian_ok",
        "starting-something",
        "list",
        "First week checklist|Business cards|A real email signature|Tell my mum",
        26,
    ),
    (
        "esther_ach",
        "small-gardens",
        "words",
        "The tomato I nearly gave up on has a flower. One flower. I'm proud of it.",
        4,
    ),
    (
        "amara_n",
        "small-gardens",
        "words",
        "Repotted the basil. It sulked for two days and now it's thriving. Relatable.",
        28,
    ),
    (
        "joel_m",
        "slow-walks",
        "words",
        "Walked to the lake without headphones. Heard three different birds and one very loud boda.",
        6,
    ),
    (
        "sarah_nm",
        "slow-walks",
        "words",
        "Rain smell after a dry week. Stood under the jacaranda for a while.",
        22,
    ),
    (
        "sarah_nm",
        "missing-someone",
        "words",
        "Cooked my mum's recipe today. It wasn't quite right, but the kitchen smelled like her house.",
        3.5,
    ),
    (
        "kito",
        "missing-someone",
        "words",
        "A year today. Still reaching for my phone to tell him things.",
        40,
    ),
    (
        "nia_t",
        "missing-someone",
        "words",
        "Found an old voice note from my sister. Listened to it twice, then went outside.",
        12,
    ),
    (
        "kito",
        "making-things",
        "words",
        "Finished a small clay bowl. It's lopsided. I love it anyway.",
        9,
    ),
    (
        "nia_t",
        "making-things",
        "list",
        "Making this week|A bookmark|Half a scarf|A very bad drawing of my cat",
        33,
    ),
    (
        "grace_a",
        "tired-parents",
        "words",
        "Ate a cold breakfast at 2 p.m. and called it lunch. We go again tomorrow.",
        7,
    ),
    (
        "esther_ach",
        "tired-parents",
        "words",
        "My son asked why the moon follows the car. I said I didn't know. He seemed satisfied.",
        18,
    ),
    (
        "daniel_s",
        "money-talk",
        "words",
        "Made a budget. Looked at it. Closed the laptop. Will open it again tomorrow, promise.",
        10,
    ),
    (
        "pat_o",
        "money-talk",
        "words",
        "Paid off the smallest loan. Not the biggest win, but it's mine.",
        48,
    ),
    (
        "pat_o",
        "animals",
        "words",
        "The neighbour's dog has decided I am his person. I have not been consulted.",
        5,
    ),
    (
        "sarah_nm",
        "animals",
        "words",
        "My cat sat on my chest until I stopped crying. Then she bit me. Balance.",
        27,
    ),
    (
        "sam_w",
        "new-city",
        "words",
        "Three months in. Today the man at the kiosk knew my order. Small thing, big thing.",
        11,
    ),
    (
        "daniel_s",
        "new-city",
        "words",
        "Still getting lost on the way home. Saw a new street market because of it.",
        35,
    ),
    (
        "nia_t",
        "faith-and-doubt",
        "words",
        "Sat in the back of church and didn't sing. That felt honest today.",
        15,
    ),
    (
        "grace_a",
        "faith-and-doubt",
        "words",
        "Prayed, then argued, then prayed again. Maybe that's the whole thing.",
        50,
    ),
]

COMMENTS = [
    "Same here. Sending a quiet wave.",
    "That is not small at all.",
    "Thank you for saying this out loud.",
    "Proud of you.",
    "I needed to read this today.",
    "Tea in hand, sitting with you.",
    "This made me smile.",
    "One step is still a step.",
]

FRIENDS = [
    ("amara_n", "kito"),
    ("amara_n", "grace_a"),
    ("amara_n", "ruth_k"),
    ("brian_ok", "ruth_k"),
    ("joel_m", "sam_w"),
    ("sarah_nm", "nia_t"),
    ("esther_ach", "grace_a"),
    ("daniel_s", "brian_ok"),
    ("kito", "nia_t"),
    ("pat_o", "esther_ach"),
]

LETTER = (
    "I keep thinking about what you said in the room last week, about letting the evenings be slow. I tried it. "
    "No phone after nine, just the window and some music. It was strange for two nights and then it was lovely.\n\n"
    "I hope your week is gentle. Write when you feel like it, not before."
)
SIGNATURE = "M8 44 C14 20 20 18 24 36 C27 48 30 22 38 24 C44 26 40 44 50 38 C58 34 62 28 70 30"

ROOMS = [
    # space, title, topic, host, others, cap, messages
    (
        "night-owls",
        "Late night, no talking required",
        "What a slow week looks like for each of us",
        "kito",
        ["amara_n", "grace_a", "sam_w"],
        12,
        [
            ("kito", "Welcome in. No need to say anything."),
            ("grace_a", "Just here for the company tonight."),
            ("sam_w", "Same. Kettle's on."),
            ("amara_n", "Slow week looks like soup and early nights for me."),
        ],
    ),
    (
        "work-life",
        "After-work unwind",
        "Leave the day at the door",
        "ruth_k",
        ["brian_ok", "daniel_s"],
        8,
        [
            ("ruth_k", "One word for today?"),
            ("brian_ok", "Long."),
            ("daniel_s", "Meetings. So many meetings."),
        ],
    ),
]


async def _user(db: AsyncSession, handle: str, name: str, pw_hash: str) -> uuid.UUID:
    found = await db.scalar(select(User.id).where(User.handle == handle))
    if found:
        return found
    user = User(
        id=uuid7(),
        email=f"{handle}@{DOMAIN}",
        password_hash=pw_hash,
        handle=handle,
        display_name=name,
        email_verified_at=datetime.now(UTC),
    )
    user.profile = Profile()
    db.add(user)
    await db.flush()
    db.add_all(
        [
            Consent(user_id=user.id, kind=ConsentKind.ADULT_18, version="18+"),
            Consent(user_id=user.id, kind=ConsentKind.TERMS, version="demo"),
        ]
    )
    return user.id


def _pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if a < b else (b, a)


async def seed_demo(db: AsyncSession, with_handle: str | None = None) -> dict[str, int]:
    rnd = random.Random(7)  # noqa: S311 - only for varied sample data
    now = datetime.now(UTC)
    if await db.scalar(select(Space.id).limit(1)) is None:
        raise RuntimeError("Run `python -m app.cli seed` first: the demo people need the spaces.")
    spaces = dict((await db.execute(select(Space.slug, Space.id))).all())
    already = await db.scalar(select(User.id).where(User.handle == PEOPLE[0][0]))
    pw = await passwords.hash_password(DEMO_PASSWORD)
    ids = {h: await _user(db, h, n, pw) for h, n, _ in PEOPLE}
    made = {"people": 0 if already else len(PEOPLE), "posts": 0, "rooms": 0}

    if not already:
        for h, _, member_of in PEOPLE:
            for slug in member_of:
                if slug in spaces:
                    db.add(
                        SpaceMember(
                            space_id=spaces[slug],
                            user_id=ids[h],
                            shown=True,
                            joined_at=now - timedelta(days=rnd.randint(3, 40)),
                        )
                    )
        await db.flush()
        for author, slug, kind, text, hours in POSTS:
            at = now - timedelta(hours=hours)
            post = Post(
                id=uuid7(), space_id=spaces[slug], author_id=ids[author], kind=kind, created_at=at
            )
            if kind == "list":
                title, *items = text.split("|")
                post.list = {"title": title, "items": items}
            else:
                post.text = text
                if len(text) < 90 and rnd.random() < 0.4:
                    post.words = {
                        "bg": rnd.choice(["#F5C242", "#CBEAE4", "#E4DDF5", "#FBD8C4"]),
                        "fg": None,
                        "font": "hand",
                        "size": "big",
                        "align": "center",
                    }
            db.add(post)
            await db.flush()
            made["posts"] += 1
            members = [h for h, _, sp in PEOPLE if slug in sp and h != author]
            for fan in rnd.sample(members, k=min(len(members), rnd.randint(0, 4))):
                db.add(
                    PostHeart(
                        post_id=post.id,
                        user_id=ids[fan],
                        created_at=at + timedelta(minutes=rnd.randint(5, 90)),
                    )
                )
            for who in rnd.sample(members, k=min(len(members), rnd.randint(0, 2))):
                db.add(
                    Comment(
                        post_id=post.id,
                        author_id=ids[who],
                        text=rnd.choice(COMMENTS),
                        created_at=at + timedelta(minutes=rnd.randint(10, 120)),
                    )
                )
        for a, b in FRIENDS:
            x, y = _pair(ids[a], ids[b])
            db.add(Friendship(user_a=x, user_b=y))
        db.add(
            Letter(
                from_id=ids["kito"],
                to_id=ids["amara_n"],
                body=LETTER,
                paper="blush",
                style="hand",
                signature=SIGNATURE,
                created_at=now - timedelta(days=1, hours=3),
                deliver_at=now - timedelta(hours=20),
            )
        )
        porch = await db.scalar(select(Room.id).where(Room.porch))
        for space, title, topic, host, others, cap, msgs in ROOMS:
            room = Room(
                id=uuid7(),
                space_id=spaces[space],
                title=title,
                topic=topic,
                cap=cap,
                created_by=ids[host],
                created_at=now - timedelta(minutes=40),
            )
            db.add(room)
            await db.flush()
            db.add(RoomHost(room_id=room.id, user_id=ids[host]))
            for h in [host, *others]:
                db.add(
                    RoomMember(
                        user_id=ids[h],
                        room_id=room.id,
                        speaking=h in (host, *others[:2]),
                        joined_at=now - timedelta(minutes=35),
                    )
                )
            for i, (h, text) in enumerate(msgs):
                db.add(
                    RoomMessage(
                        room_id=room.id,
                        author_id=ids[h],
                        text=text,
                        created_at=now - timedelta(minutes=30 - i * 4),
                    )
                )
            made["rooms"] += 1
        later = Room(
            id=uuid7(),
            space_id=spaces["night-owls"],
            title="Write-it-out hour",
            topic="Writing quietly, then sharing one line",
            cap=8,
            created_by=ids["esther_ach"],
            starts_at=(now + timedelta(hours=3)).replace(minute=0, second=0, microsecond=0),
        )
        db.add(later)
        await db.flush()
        db.add(RoomHost(room_id=later.id, user_id=ids["esther_ach"]))
        if porch:
            for h in ("joel_m", "sarah_nm", "pat_o"):
                db.add(
                    RoomMember(
                        user_id=ids[h],
                        room_id=porch,
                        speaking=h != "pat_o",
                        joined_at=now - timedelta(minutes=20),
                    )
                )
            db.add(
                RoomMessage(
                    room_id=porch,
                    author_id=ids["joel_m"],
                    text="Evening, porch.",
                    created_at=now - timedelta(minutes=15),
                )
            )
            db.add(
                RoomMessage(
                    room_id=porch,
                    author_id=ids["sarah_nm"],
                    text="Hi Joel. Long day, glad to sit.",
                    created_at=now - timedelta(minutes=12),
                )
            )

    if with_handle:
        me = await db.scalar(select(User.id).where(User.handle == with_handle.lstrip("@").lower()))
        if me is None:
            raise RuntimeError(
                f"No account with the handle {with_handle}. Sign up first, then run this again."
            )
        for slug in ("night-owls", "work-life"):
            if await db.get(SpaceMember, (spaces[slug], me)) is None:
                db.add(SpaceMember(space_id=spaces[slug], user_id=me))
        for h in ("amara_n", "kito", "ruth_k"):
            x, y = _pair(me, ids[h])
            if await db.get(Friendship, (x, y)) is None:
                db.add(Friendship(user_a=x, user_b=y))
        asking = await db.scalar(
            select(FriendRequest.id).where(
                FriendRequest.from_id == ids["grace_a"], FriendRequest.to_id == me
            )
        )
        if asking is None:
            db.add(FriendRequest(from_id=ids["grace_a"], to_id=me, via="Night owls"))
        has_letter = await db.scalar(
            select(Letter.id).where(Letter.from_id == ids["amara_n"], Letter.to_id == me)
        )
        if has_letter is None:
            db.add(
                Letter(
                    from_id=ids["amara_n"],
                    to_id=me,
                    body=LETTER,
                    paper="sage",
                    style="hand",
                    signature=SIGNATURE,
                    created_at=now - timedelta(hours=26),
                    deliver_at=now - timedelta(hours=2),
                )
            )
    await db.commit()
    return made
