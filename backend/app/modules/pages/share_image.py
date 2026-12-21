"""The picture a shared post shows: in WhatsApp's link preview, and as "Save image" in the app.

1200 × 630, drawn here so every post gets one: words on their own colour and writing, a list, or a voice
note. Never a name unless the author chose to show it. Fonts are the website's own (in ./fonts).
"""

from contextlib import suppress
from dataclasses import dataclass
from functools import cache
from io import BytesIO
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
PAD = 72
CREAM = "#FCF4E7"
PAPER = "#FFFBF1"
INK = "#1B2240"
LIGHT = "#FFFDF8"
RUST = "#C2410C"
RULE = (31, 138, 125, 77)
DARK = {"#C2410C", "#1B2240", "#1F8A7D"}
FONTS = Path(__file__).parent / "fonts"

Font = ImageFont.FreeTypeFont

# the same writing as the app: file, weight
FAMILY = {
    "plain": ("figtree.ttf", 600),
    "hand": ("caveat.ttf", 600),
    "display": ("bricolage-grotesque.ttf", 800),
}


@cache
def _font(file: str, size: int, weight: int) -> Font:
    f = ImageFont.truetype(str(FONTS / file), size)
    with suppress(OSError):  # a FreeType without variable fonts: the font's default weight
        f.set_variation_by_axes([weight])
    return f


@cache
def _blank(file: str) -> bytes:
    """What the font draws for a character it doesn't have (an empty box)."""
    return bytes(_font(file, 40, 400).getmask("\U0010fffd"))


@cache
def _can_draw(file: str, ch: str) -> bool:
    return ch in "\n " or bytes(_font(file, 40, 400).getmask(ch)) != _blank(file)


def _drawable(text: str, file: str) -> str:
    """Drop what the font can't draw (emoji mostly) rather than print empty boxes."""
    out = "".join(ch for ch in text if _can_draw(file, ch))
    return "\n".join(" ".join(line.split()) for line in out.split("\n")).strip()


def _wrap(d: ImageDraw.ImageDraw, text: str, font: Font, width: int) -> list[str]:
    lines: list[str] = []
    for para in text.split("\n"):
        words = para.split(" ")
        line = ""
        for w in words:
            trial = f"{line} {w}".strip()
            if d.textlength(trial, font=font) <= width or not line:
                line = trial
            else:
                lines.append(line)
                line = w
        lines.append(line)
    return lines


def _fit(
    d: ImageDraw.ImageDraw, text: str, file: str, weight: int, width: int, height: int, big: int
) -> tuple[Font, list[str], int]:
    """The biggest size (up to `big`) at which the words fit; a long post ends in an ellipsis."""
    size = big
    while True:
        font = _font(file, size, weight)
        lh = round(size * 1.25)
        lines = _wrap(d, text, font, width)
        if len(lines) * lh <= height or size <= 34:
            break
        size -= 4
    most = max(1, height // lh)
    if len(lines) > most:
        lines = lines[:most]
        last = lines[-1]
        while last and d.textlength(last + "…", font=font) > width:
            last = last.rsplit(" ", 1)[0] if " " in last else last[:-1]
        lines[-1] = last + "…"
    return font, lines, lh


@dataclass
class Card:
    kind: str  # words | list | voice
    text: str
    where: str  # "From someone in Night owls" or "Amara in Night owls"
    style: dict[str, Any] | None = None  # the words' look, as the post keeps it
    list_title: str = ""
    list_items: tuple[str, ...] = ()
    voice_secs: int = 0


def _footer(d: ImageDraw.ImageDraw, where: str, fg: str) -> None:
    small = _font("figtree.ttf", 30, 700)
    where = _drawable(where, "figtree.ttf")
    while where and d.textlength(where, font=small) > W - 2 * PAD - 220:
        where = where[:-2].rstrip() + "…"
    d.text((PAD, H - PAD + 6), where, font=small, fill=fg, anchor="ls")
    nia = _font("bricolage-grotesque.ttf", 40, 800)
    mind_w = d.textlength("mind", font=nia)
    x = W - PAD - mind_w
    d.text((x, H - PAD + 6), "mind", font=nia, fill=fg, anchor="ls")
    d.text((x, H - PAD + 6), "nia", font=nia, fill=RUST if fg == INK else "#F5C242", anchor="rs")


def _words(img: Image.Image, d: ImageDraw.ImageDraw, c: Card) -> str:
    st = c.style or {}
    bg = st.get("bg", "none")
    family = FAMILY.get(st.get("font", "plain"), FAMILY["plain"])
    fg = st.get("fg") or (LIGHT if bg in DARK else INK)
    if bg.startswith("#"):
        d.rectangle((0, 0, W, H), fill=bg)
    else:
        d.rectangle((0, 0, W, H), fill=PAPER if bg == "paper" else CREAM)
        fg = INK
    text = _drawable(c.text, family[0]) or "…"
    big = 96 if st.get("size") == "big" else 80
    if family[0] == "caveat.ttf":
        big += 24  # handwriting reads smaller at the same size
    font, lines, lh = _fit(d, text, family[0], family[1], W - 2 * PAD, H - 2 * PAD - 70, big)
    block = len(lines) * lh
    top = PAD + max(0, (H - 2 * PAD - 70 - block) // 2)
    if bg == "paper":  # ruled lines just under each line of words, like the app's paper
        rules = Image.new("RGBA", (W, H))
        rd = ImageDraw.Draw(rules)
        first = top + round(lh * 0.8) + 10
        for y in range(first - lh * ((first - 20) // lh), H - PAD - 50, lh):
            rd.line((0, y, W, y), fill=RULE, width=2)
        img.alpha_composite(rules)
    center = st.get("align") == "center"
    for i, line in enumerate(lines):
        y = top + i * lh + round(lh * 0.8)
        if center:
            d.text((W // 2, y), line, font=font, fill=fg, anchor="ms")
        else:
            d.text((PAD, y), line, font=font, fill=fg, anchor="ls")
    return fg


def _list(d: ImageDraw.ImageDraw, c: Card) -> str:
    d.rectangle((0, 0, W, H), fill=CREAM)
    title_font, title, tlh = _fit(
        d,
        _drawable(c.list_title, "bricolage-grotesque.ttf") or "A list",
        "bricolage-grotesque.ttf",
        800,
        W - 2 * PAD,
        140,
        64,
    )
    y = PAD
    for line in title:
        y += tlh
        d.text((PAD, y - round(tlh * 0.2)), line, font=title_font, fill=INK, anchor="ls")
    item = _font("figtree.ttf", 40, 600)
    y += 24
    room = (H - PAD - 70 - y) // 56
    items = [_drawable(i, "figtree.ttf") for i in c.list_items]
    shown = items[:room] if len(items) <= room else items[: max(0, room - 1)]
    for it in shown:
        y += 56
        d.ellipse((PAD, y - 24, PAD + 14, y - 10), fill=RUST)
        line = it
        while line and d.textlength(line, font=item) > W - 2 * PAD - 40:
            line = line[:-2].rstrip() + "…"
        d.text((PAD + 36, y), line, font=item, fill=INK, anchor="ls")
    if len(shown) < len(items):
        y += 56
        d.text(
            (PAD + 36, y), f"and {len(items) - len(shown)} more", font=item, fill=RUST, anchor="ls"
        )
    return INK


def _voice(d: ImageDraw.ImageDraw, c: Card) -> str:
    d.rectangle((0, 0, W, H), fill="#CBEAE4")
    # a round play button and a row of bars, like the app's player
    cx, cy, r = PAD + 56, 220, 56
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=INK)
    d.polygon([(cx - 16, cy - 26), (cx - 16, cy + 26), (cx + 28, cy)], fill=LIGHT)
    heights = [28, 52, 80, 44, 96, 64, 36, 72, 100, 56, 30, 68, 88, 48, 24, 60, 84, 40, 70, 34]
    x = cx + r + 40
    for h in heights:
        d.rounded_rectangle((x, cy - h // 2, x + 14, cy + h // 2), radius=7, fill=INK)
        x += 30
    mins, secs = divmod(max(1, c.voice_secs), 60)
    d.text(
        (x + 16, cy + 14),
        f"{mins}:{secs:02d}",
        font=_font("figtree.ttf", 40, 700),
        fill=INK,
        anchor="ls",
    )
    text = _drawable(c.text, "figtree.ttf")
    if text:
        font, lines, lh = _fit(d, text, "figtree.ttf", 600, W - 2 * PAD, H - 340 - PAD - 40, 52)
        for i, line in enumerate(lines):
            d.text((PAD, 340 + i * lh + round(lh * 0.8)), line, font=font, fill=INK, anchor="ls")
    else:
        d.text((PAD, 400), "A voice note", font=_font("caveat.ttf", 72, 600), fill=INK, anchor="ls")
    return INK


def render(c: Card) -> bytes:
    img = Image.new("RGBA", (W, H), CREAM)
    d = ImageDraw.Draw(img)
    if c.kind == "list":
        fg = _list(d, c)
    elif c.kind == "voice":
        fg = _voice(d, c)
    else:
        fg = _words(img, d, c)
    _footer(d, c.where, fg)
    out = BytesIO()
    img.convert("RGB").save(out, "PNG")
    return out.getvalue()
