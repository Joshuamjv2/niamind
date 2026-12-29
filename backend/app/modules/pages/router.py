"""Each space's public page, for search engines and shared links.

niamind.com/spaces/<name> is passed through to here by the website, so the page arrives complete: its
name, what it's about, its photos and house rules, and one button to join. Nothing members wrote is on it,
and no names or counts: who is in a space and what they say stays inside the app.
"""

import asyncio
import uuid
from datetime import UTC, datetime
from html import escape
from typing import Annotated
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Query, Response
from fastapi.responses import RedirectResponse
from pydantic import BeforeValidator
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.config import get_settings
from app.errors import AppError
from app.modules.accounts.deps import Session
from app.modules.accounts.models import User
from app.modules.circle import links
from app.modules.emojis.words import plain
from app.modules.media import service as media
from app.modules.media.schemas import MediaOut
from app.modules.media.storage import get_storage
from app.modules.pages import share_image
from app.modules.posts import service as posts
from app.modules.posts.models import Post
from app.modules.rooms.models import Room
from app.modules.spaces.models import Space
from app.modules.spaces.service import get_open
from app.modules.topics import service as topics

router = APIRouter(prefix="/p", tags=["pages"], include_in_schema=False)

_drawing = asyncio.Semaphore(
    2
)  # pictures drawn at once: a flood of asks waits, and the app stays quick
CACHE = "public, max-age=300, s-maxage=600"


def _id(v: str) -> uuid.UUID:
    """A mistyped or cut-off link is one that finds nothing, so people get the page and not an error."""
    try:
        return uuid.UUID(v)
    except ValueError:
        return uuid.UUID(int=0)


LinkId = Annotated[uuid.UUID, BeforeValidator(_id)]


def _origin(url: str) -> str:
    u = urlsplit(url)
    return f"{u.scheme}://{u.netloc}"


def _clip(text: str, n: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1].rsplit(" ", 1)[0] + "…"


def _headers(*, secret: bool = False) -> dict[str, str]:
    """`secret`: a letter's page. A strict policy of its own: no scripts at all; styles and fonts from the website it's shown on (with or
    without www: the website passes the page through, so its files come from the same place); photos from
    the photo store."""
    storage = get_storage()
    images = {"'self'"}
    if storage is not None:
        images.add(_origin(storage.public_url("x")))
    form = "'self'" if secret else "'none'"
    return {
        "Content-Security-Policy": (
            "default-src 'none'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; "
            f"img-src {' '.join(sorted(images))} data:; "
            f"base-uri 'none'; form-action {form}; frame-ancestors 'none'"
        ),
        "X-Content-Type-Options": "nosniff",
        # a letter's address is its key: never kept in between, never passed on
        "Referrer-Policy": "no-referrer" if secret else "strict-origin-when-cross-origin",
        "Cache-Control": "no-store" if secret else CACHE,
    }


def _picture(m: MediaOut, alt: str, sizes: str, cls: str, eager: bool = False) -> str:
    if not m.variants:
        return ""
    biggest = m.variants[-1]
    webp = ", ".join(f"{escape(v.url)} {v.width}w" for v in m.variants)
    avif = ", ".join(f"{escape(v.avif)} {v.width}w" for v in m.variants if v.avif)
    source = f'<source type="image/avif" srcset="{avif}" sizes="{sizes}">' if avif else ""
    load = 'fetchpriority="high"' if eager else 'loading="lazy"'
    return (
        f'<picture class="{cls}">{source}<img src="{escape(biggest.url)}" srcset="{webp}" sizes="{sizes}" '
        f'width="{biggest.width}" height="{biggest.height}" alt="{escape(m.alt_text or alt)}" '
        f'decoding="async" {load}></picture>'
    )


def _og_image(m: MediaOut | None) -> tuple[str, int, int]:
    if m and m.variants:
        v = min(m.variants, key=lambda v: abs(v.width - 1200))
        return v.url, v.width, v.height
    return f"{get_settings().site_url}/og.png", 1200, 630


def _shell(title: str, head: str, body: str) -> str:
    site = get_settings().site_url
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{escape(title)}</title>
  <link rel="stylesheet" href="/space-page.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="theme-color" content="#FCF4E7">
  {head}
</head>
<body>
  <header class="top"><a class="mark" href="{site}/">nia<b>mind</b></a></header>
  <main>{body}</main>
  <footer class="foot">
    <a href="{site}/">What is Niamind?</a>
    <a href="{site}/privacy.html">Privacy</a>
    <a href="{site}/terms.html">Terms</a>
  </footer>
</body>
</html>
"""


# what stands for a space nobody has picked a picture for (the app's SpaceBadge draws the same)
CUP = (
    '<svg viewBox="0 0 48 48" width="62%" fill="none" stroke="#1B2240" stroke-width="2.2" stroke-linecap="round" '
    'stroke-linejoin="round"><path d="M10 20h22v9a8 8 0 0 1-8 8h-6a8 8 0 0 1-8-8z" fill="#CBEAE4"/>'
    '<path d="M32 23h3a4.5 4.5 0 0 1 0 9h-4"/><path d="M18 14c-2.5-3 2.5-4 0-7M25 14c-2.5-3 2.5-4 0-7" '
    'stroke="#C2410C"/></svg>'
)


def _badge(space: Space, small: bool = False) -> str:
    c, what = (space.colour, escape(space.initial)) if space.initial else ("#F3E6CF", CUP)
    kind = "badge small" if small else "badge"
    return f'<span class="{kind}" style="--c:{escape(c)}" aria-hidden="true">{what}</span>'


def _space_page(
    space: Space, cover: MediaOut | None, photos: list[MediaOut], invited: bool = False
) -> str:
    s = get_settings()
    name = escape(space.title)
    url = f"{s.site_url}/spaces/{space.slug}"
    description = _clip(space.about, 160) or f"{space.title}, a space on Niamind."
    img, w, h = _og_image(cover or (photos[0] if photos else None))
    join = f"{s.frontend_url}/join/{space.slug}"
    cta = f"Ask to join {name}" if space.private else f"Join {name}"
    quiet = '<meta name="robots" content="noindex">' if space.private else ""

    head = f"""{quiet}<meta name="description" content="{escape(description)}">
  <link rel="canonical" href="{escape(url)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Niamind">
  <meta property="og:title" content="{name} on Niamind">
  <meta property="og:description" content="{escape(description)}">
  <meta property="og:url" content="{escape(url)}">
  <meta property="og:image" content="{escape(img)}">
  <meta property="og:image:width" content="{w}">
  <meta property="og:image:height" content="{h}">
  <meta name="twitter:card" content="summary_large_image">"""

    hero = (
        _picture(cover, space.title, "(min-width: 760px) 720px, 100vw", "cover", eager=True)
        if cover
        else _badge(space)
    )
    about = "".join(f"<p>{escape(p)}</p>" for p in space.about.split("\n") if p.strip())
    gallery = ""
    rest = [p for p in photos if not cover or p.id != cover.id]
    if rest:
        tiles = "".join(
            f"<li>{_picture(p, f'A photo from {space.title}', '(min-width: 760px) 240px, 50vw', 'tile')}</li>"
            for p in rest
        )
        gallery = f'<ul class="photos" aria-label="Photos">{tiles}</ul>'
    rules = ""
    if space.rules:
        items = "".join(
            f"<li><b>{escape(str(r.get('title', '')))}</b>"
            + (f"<span>{escape(str(r['detail']))}</span>" if r.get("detail") else "")
            + "</li>"
            for r in space.rules
        )
        rules = f'<section class="rules" aria-labelledby="rules"><h2 id="rules">House rules</h2><ol>{items}</ol></section>'
    # a second way in at the bottom, once there's something to scroll past
    end = (
        f'<p class="cta end"><a class="btn" href="{escape(join)}">{cta}</a></p>'
        if gallery or rules
        else ""
    )
    body = f"""
    <article class="space">
      {hero}
      <p class="kicker">{"you’re invited to a space" if invited else "a space on Niamind"}</p>
      <h1>{name}</h1>
      <div class="about">{about}</div>
      <p class="cta"><a class="btn" href="{escape(join)}">{cta}</a></p>
      {gallery}
      {rules}
      {end}
    </article>"""
    return _shell(f"{space.title} · a space on Niamind", head, body)


@router.get("/spaces/{slug}")
async def space_page(slug: str, db: Session, invited: bool = False) -> Response:
    try:
        space = await get_open(db, slug)
    except AppError:
        body = f'<article class="space"><h1>No space here</h1><p class="cta"><a class="btn" href="{get_settings().site_url}/">Go to Niamind</a></p></article>'
        html = _shell("No space here · Niamind", '<meta name="robots" content="noindex">', body)
        return Response(html, status_code=404, media_type="text/html", headers=_headers())
    covers = await media.covers(db, [space.id])
    photos = (await media.galleries(db, [space.id])).get(space.id, [])
    html = _space_page(space, covers.get(space.id), photos, invited)
    return Response(html, media_type="text/html", headers=_headers())


@router.get("/sitemap-spaces.xml")
async def sitemap(db: Session) -> Response:
    """Every open space's page, for search engines. The website's robots.txt points here."""
    site = get_settings().site_url
    rows = (
        await db.execute(
            select(Space.slug, Space.opened_at, Space.created_at).where(
                Space.status == "open", ~Space.private
            )
        )
    ).all()

    def day(t: datetime | None) -> str:
        return f"<lastmod>{t.date().isoformat()}</lastmod>" if t else ""

    urls = "".join(
        f"<url><loc>{escape(f'{site}/spaces/{slug}')}</loc>{day(opened or created)}</url>"
        for slug, opened, created in sorted(rows)
    )
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n'
    return Response(xml, media_type="application/xml", headers={"Cache-Control": CACHE})


# ---- shared posts -------------------------------------------------------------------------------
# niamind.com/posts/<id> and its picture are passed through to here, like space pages. A post's page is up only
# while it's shared and its author allows it (posts.public_post). Never indexed by search engines; no comments.


def _where(space: Space, name: str | None) -> str:
    return f"{name} in {space.title}" if name else f"From someone in {space.title}"


def _gone() -> Response:
    site = get_settings().site_url
    body = (
        '<article class="space"><h1>This post isn’t shared any more</h1>'
        f'<p class="cta"><a class="btn" href="{site}/">Go to Niamind</a></p></article>'
    )
    html = _shell("Niamind", '<meta name="robots" content="noindex">', body)
    return Response(html, status_code=404, media_type="text/html", headers=_headers())


def _summary(post: Post) -> str:
    if post.kind == "list" and post.list:
        return str(post.list.get("title", "A list"))
    if post.kind == "voice":
        return plain(post.text) or "A voice note"
    return plain(post.text) or "A photo"


def _ago(t: datetime) -> str:
    days = (datetime.now(UTC).date() - t.astimezone(UTC).date()).days
    if days <= 0:
        return "today"
    if days == 1:
        return "yesterday"
    if days < 14:
        return f"{days} days ago"
    return t.strftime("%-d %B %Y")


# the post's own look, as in the app: its colour, its writing, its size
DARK = {"#c2410c", "#1b2240", "#1f8a7d"}
WRITING = {"hand": "hand", "display": "display", "plain": "plain"}


def _post_card(post: Post, photos: list[MediaOut], where: str, title: str) -> str:
    style = post.words or {}
    bg = str(style.get("bg", "none"))
    words = "".join(
        f"<p>{escape(line)}</p>" for line in plain(post.text).split("\n") if line.strip()
    )
    look = ["postcard"]
    css = ""
    if post.kind == "list" and post.list:
        items = "".join(f"<li>{escape(str(i))}</li>" for i in post.list.get("items", []))
        inner = f'<p class="list-title">{escape(str(post.list.get("title", "")))}</p><ul class="list">{items}</ul>'
    elif post.kind == "voice":
        secs = int((post.voice or {}).get("secs", 0))
        length = f" · {secs // 60}:{secs % 60:02d}" if secs else ""
        inner = f'<p class="voice">A voice note{length}</p><div class="words">{words}</div>'
    else:
        if bg.startswith("#"):
            fg = str(style.get("fg") or ("#FFFDF8" if bg.lower() in DARK else "#1B2240"))
            css = f' style="--bg:{escape(bg)};--fg:{escape(fg)}"'
            look.append("coloured")
        elif bg == "paper":
            look.append("paper")
        look.append(f"w-{WRITING.get(str(style.get('font', 'plain')), 'plain')}")
        if style.get("size") == "big":
            look.append("big")
        if style.get("align") == "center":
            look.append("center")
        inner = f'<div class="words">{words}</div>' if words else ""
    shown = ""
    if photos:
        tiles = "".join(
            f"<li>{_picture(p, f'A photo shared in {title}', '(min-width: 760px) 360px, 100vw', 'tile', eager=i == 0)}</li>"
            for i, p in enumerate(photos)
        )
        shown = f'<ul class="photos" aria-label="Photos">{tiles}</ul>'
    return (
        f'<figure class="{" ".join(look)}"{css}>{inner}{shown}'
        f'<figcaption class="by">{escape(where)}<span>on Niamind</span></figcaption></figure>'
    )


def _from_space(space: Space, topics: list[str], join: str) -> str:
    chips = "".join(f"<li>{escape(t)}</li>" for t in topics)
    rules = ""
    if space.rules:
        titles = " · ".join(escape(str(r.get("title", ""))) for r in space.rules)
        n = len(space.rules)
        rules = (
            f'<p class="rules-short"><b>{n} house {"rule" if n == 1 else "rules"}</b>'
            f"<span>{titles}</span></p>"
        )
    cta = f"Join {escape(space.title)}"
    return f"""
      <section class="from-space" aria-labelledby="from">
        <p class="label">Where it’s from</p>
        <div class="box">
          <div class="sp">
            {_badge(space, small=True)}
            <div><h2 id="from">{escape(space.title)}</h2><span class="status">Open · anyone can join</span></div>
          </div>
          <p class="about-short">{escape(_clip(space.about, 220))}</p>
          {f'<ul class="chips" aria-label="Topics">{chips}</ul>' if chips else ""}
          {rules}
          <p class="cta"><a class="btn wide" href="{escape(join)}">{cta}</a></p>
        </div>
      </section>"""


def _new_here() -> str:
    site = get_settings().site_url
    return f"""
      <section class="new-here" aria-labelledby="new">
        <h2 id="new">New to Niamind?</h2>
        <p class="lede">A calmer place to be online.</p>
        <ul class="facts">
          <li><b>A journal that’s just yours</b><span>Pages, notes and to-dos, just for you.</span></li>
          <li><b>Small spaces, not one big feed</b><span>No like counts. Hearts are private.</span></li>
          <li><b>Letters to friends</b><span>They arrive later, like real post.</span></li>
        </ul>
        <a class="more" href="{site}/">Find out more →</a>
      </section>"""


@router.get("/posts/{post_id}")
async def post_page(post_id: LinkId, db: Session) -> Response:
    found = await posts.public_post(db, post_id)
    if found is None:
        return _gone()
    post, space, name = found
    s = get_settings()
    where = _where(space, name)
    url = f"{s.site_url}/posts/{post.id}"
    picture = f"{s.site_url}/posts/{post.id}/image.png"
    photos = (await media.for_posts(db, [post.id])).get(post.id, [])
    text = _summary(post)
    if photos and not post.text:
        img, w, h = _og_image(photos[0])
    else:
        img, w, h = picture, share_image.W, share_image.H
    join = f"{s.frontend_url}/join/{space.slug}"
    head = f"""<meta name="robots" content="noindex">
  <meta name="description" content="{escape(_clip(text, 160))}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Niamind">
  <meta property="og:title" content="{escape(where)}">
  <meta property="og:description" content="{escape(_clip(text, 160))}">
  <meta property="og:url" content="{escape(url)}">
  <meta property="og:image" content="{escape(img)}">
  <meta property="og:image:width" content="{w}">
  <meta property="og:image:height" content="{h}">
  <meta property="og:image:alt" content="{escape(_clip(text, 120))}">
  <meta name="twitter:card" content="summary_large_image">"""
    names = await topics.names(db, (await topics.for_spaces(db, [space.id])).get(space.id, []))
    body = f"""
    <article class="space shared">
      <p class="label">Shared from {escape(space.title)} · {_ago(post.created_at)}</p>
      {_post_card(post, photos, where, space.title)}
      {_from_space(space, names, join)}
      {_new_here()}
    </article>"""
    return Response(
        _shell(f"{where} · Niamind", head, body), media_type="text/html", headers=_headers()
    )


@router.get("/posts/{post_id}/image.png")
async def post_image(post_id: LinkId, db: Session) -> Response:
    found = await posts.public_post(db, post_id)
    if found is None:
        return Response(status_code=404, headers={"Cache-Control": "no-store"})
    post, space, name = found
    if not post.text and post.kind == "words":
        photos = (await media.for_posts(db, [post.id])).get(post.id, [])
        if photos:  # a photo with no words: the photo is its picture
            img, _, _ = _og_image(photos[0])
            return RedirectResponse(img, status_code=302, headers={"Cache-Control": CACHE})
    card = share_image.Card(
        kind=post.kind,
        text=plain(post.text),
        where=_where(space, name),
        style=post.words,
        list_title=str((post.list or {}).get("title", "")),
        list_items=tuple(str(i) for i in (post.list or {}).get("items", [])),
        voice_secs=int((post.voice or {}).get("secs", 0)),
    )
    async with _drawing:
        png = await run_in_threadpool(share_image.render, card)
    # short cache: when the author stops sharing, the picture goes soon after the page does
    return Response(
        png,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff"},
    )


# ---------- an invite to a room ----------
# niamind.com/rooms/<id>?in=<its space> from anyone in it; ?code=<digits> from a private room's host. What it's
# about, when and how long; never who is in it, not even its host.


def _when(t: datetime, tz: str) -> tuple[str, str, str]:
    """The day, the time and whose clock: the page can't know the reader's."""
    try:
        here, city = t.astimezone(ZoneInfo(tz)), tz.rsplit("/", 1)[-1].replace("_", " ")
    except (ZoneInfoNotFoundError, ValueError):
        here, city = t.astimezone(UTC), "UTC"
    clock = f"{here.hour % 12 or 12}:{here:%M} {'am' if here.hour < 12 else 'pm'}"
    return f"{here:%A} {here.day} {here:%B}", clock, f"{city} time"


def _length(minutes: int) -> str:
    hours, left = divmod(minutes, 60)
    parts = [f"{hours} hour{'s' if hours > 1 else ''}"] if hours else []
    return " ".join([*parts, *([f"{left} minutes"] if left or not hours else [])])


def _fact(path: str, bg: str, title: str, sub: str) -> str:
    return (
        f'<li><svg viewBox="0 0 24 24" aria-hidden="true" style="background:{bg}"><path d="{path}"/></svg>'
        f"<div><b>{escape(title)}</b><span>{escape(sub)}</span></div></li>"
    )


CLOCK = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2"
GLASS = "M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"
PEOPLE = "M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c.6-3 2.6-5 5-5s4.4 2 5 5M11 20c.6-3 2.6-5 5-5s4.4 2 5 5"


def _room_shell(title: str, inner: str, head: str = "", status: int = 200) -> Response:
    html = _shell(
        title,
        f'<meta name="robots" content="noindex">\n  {head}',
        f'<article class="space room">{inner}</article>',
    )
    return Response(html, status_code=status, media_type="text/html", headers=_headers(secret=True))


@router.get("/rooms/{room_id}")
async def room_page(
    room_id: LinkId,
    db: Session,
    code: Annotated[str, Query(max_length=12)] = "",
    space: Annotated[str, Query(alias="in", max_length=80)] = "",
) -> Response:
    s = get_settings()
    now = datetime.now(UTC)
    room = await db.get(Room, room_id)
    where = await db.get(Space, room.space_id) if room is not None and room.space_id else None
    over = room is None or room.closing_at or (room.ends_at is not None and room.ends_at <= now)
    if room is None or over or (where is not None and where.status != "open"):
        try:
            its = await get_open(db, space) if space else None
        except AppError:
            its = None
        more = (
            f'<p>It was in {escape(its.title)}.</p><p class="cta"><a class="btn" href="{s.site_url}/spaces/{its.slug}">See {escape(its.title)}</a></p>'
            if its
            else f'<p class="cta"><a class="btn" href="{s.site_url}/">Go to Niamind</a></p>'
        )
        return _room_shell(
            "This room has ended · Niamind",
            f'<div class="box"><h1>This room has ended</h1>{more}</div>',
            status=404,
        )
    host = await db.get(User, room.created_by) if room.created_by else None
    tz = host.timezone if host else "Africa/Kampala"
    secret = room.code is not None
    hidden = secret or (where is not None and where.private)
    title = "A private room" if secret else "A room" if hidden else room.title
    facts, at = [], "Open now"
    if room.starts_at and room.starts_at > now:
        day, clock, zone = _when(room.starts_at, tz)
        at = f"{day}, {clock} {zone}"
        facts.append(_fact(CLOCK, "#fff1c7", f"{day}, {clock}", zone))
        if room.ends_at:
            minutes = round((room.ends_at - room.starts_at).total_seconds() / 60)
            facts.append(
                _fact(
                    GLASS,
                    "#cbeae4",
                    _length(minutes),
                    "Every week at this time" if room.weekly_tz else "How long it lasts",
                )
            )
    else:
        until = ""
        if room.ends_at:
            _, clock, zone = _when(room.ends_at, tz)
            until = f"Until {clock} {zone}"
        facts.append(_fact(CLOCK, "#fff1c7", "Open now", until))
    facts.append(_fact(PEOPLE, "#fbd9c6", f"Up to {room.cap} people", "You come in listening"))
    about = f'<p class="about">{escape(room.topic)}</p>' if room.topic and not hidden else ""
    in_ = (
        f'<p class="in"><span>In the space</span><b>{escape(where.title)}</b></p>'
        if where is not None and not secret
        else ""
    )
    if secret and not (code.isdigit() and len(code) == 6):
        in_ = '<p class="in"><span>Ask whoever invited you</span><b>You’ll need its code</b></p>'
    q = f"?code={code if code.isdigit() and len(code) == 6 else 'ask'}" if secret else ""
    if where is not None and not secret:
        q = f"?in={where.slug}"
    said = escape(" · ".join([at, *([where.title] if where and not secret else [])]))
    head = f"""<meta property="og:type" content="website">
  <meta property="og:site_name" content="Niamind">
  <meta property="og:title" content="You’re invited: {escape(title)}">
  <meta property="og:description" content="{said}">
  <meta property="og:image" content="{s.site_url}/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">"""
    inner = f"""<div class="box"><p class="kicker">you’re invited to a room</p>
      <h1>{escape(title)}</h1>
      {about}
      <ul class="when">{"".join(facts)}</ul>
      {in_}</div>
      <p class="cta"><a class="btn wide" href="{escape(f"{s.frontend_url}/come/{room.id}{q}")}">Join to come in</a></p>
      <p class="small">Free, for 18 and over. Nothing to install.</p>"""
    return _room_shell(f"{title} · Niamind", inner, head)


# ---------- a letter from a link ----------
# niamind.com/letters/<code>, also what a chat app reads for its preview: who wrote and a picture of a sealed
# letter. Never a word of it: those are fetched by the app when the seal is broken (circle/links.py).

WAX = "M63 34 60 44 57 52 48 57 41 62 32 61 23 60 16 54 9 47 7 38 6 29 11 21 17 13 26 9 35 5 44 9 52 13 58 21Z"


def _seal(letter: str) -> str:
    return (
        '<svg class="seal" viewBox="0 0 68 68" aria-hidden="true">'
        f'<path d="{WAX}" fill="#C2410C" stroke="#7A2605"/>'
        '<circle cx="34" cy="34" r="19" fill="none" stroke="#8A2C06" stroke-width="1.6"/>'
        '<text x="34" y="42" text-anchor="middle" font-size="23" font-weight="800" fill="#F0753F">'
        f"{escape(letter)}</text></svg>"
    )


def _letter_page(title: str, inner: str, head: str = "", status: int = 200) -> Response:
    html = _shell(
        title,
        f'<meta name="robots" content="noindex">\n  {head}',
        f'<article class="space sealed"><div class="box">{inner}</div></article>',
    )
    return Response(html, status_code=status, media_type="text/html", headers=_headers(secret=True))


@router.get("/letters/{code}")
async def letter_page(code: str, db: Session) -> Response:
    s = get_settings()
    found = await links.find(db, code)
    if found is None:
        return _letter_page(
            "A letter on Niamind",
            "<h1>This letter isn’t here any more</h1><p>Ask your friend to send another.</p>",
            status=404,
        )
    link, writer = found
    who = links.first_name(writer)
    title = f"{who} wrote you a letter"
    head = f"""<meta name="description" content="Open it when you’re ready.">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Niamind">
  <meta property="og:title" content="{escape(title)}">
  <meta property="og:description" content="Open it when you’re ready.">
  <meta property="og:image" content="{s.site_url}/letter.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A sealed letter">
  <meta name="twitter:card" content="summary_large_image">"""
    go = f"{s.frontend_url}/letter/{link.code}"
    inner = f"""{_seal(who[:1])}
      <h1>{escape(who)} sealed this for you.</h1>
      <p>Open it when you’re ready. You don’t need an account to read it.</p>
      <p class="cta"><a class="btn" href="{escape(go)}">Break the seal</a></p>"""
    return _letter_page(title, inner, head)


@router.get("/letters/no-more/{who}")
async def no_more_page(who: str) -> Response:
    """Asks first: email apps open links by themselves."""
    inner = """<h1>No more letters by email?</h1>
      <p>We won’t email you anyone’s letter again.</p>
      <form method="post" class="cta"><button class="btn" type="submit">Don’t email me again</button></form>"""
    return _letter_page("No more letters by email", inner)


@router.post("/letters/no-more/{who}")
async def no_more(who: str, db: Session) -> Response:
    if len(who) == 64 and all(c in "0123456789abcdef" for c in who):
        await links.no_more(db, who)
    return _letter_page("Done", "<h1>Done</h1><p>We won’t email you letters again.</p>")
