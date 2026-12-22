"""The drawn face: what may be stored, and the face shown when someone has not made one.

A face is a small set of named choices (hair style, eyes, ...) and colours. Only names from these lists
and colours written as #RRGGBB are stored, so nothing else can reach anyone's screen.
"""

import hashlib
import re
import uuid
from typing import Any

from pydantic import BaseModel

# The choices, in the order the maker shows them. Keep in step with the web app's ui/face.ts.
CHOICES: dict[str, tuple[str, ...]] = {
    "face": ("round", "oval", "square", "heart"),
    "eyes": ("dots", "happy", "calm", "wide"),
    "brows": ("soft", "straight", "arched", "thick"),
    "mouth": ("smile", "grin", "neutral", "o"),
    "cheeks": ("none", "blush", "freckles"),
    "hair": (
        "short",
        "curly",
        "afro",
        "locs_short",
        "locs",
        "locs_up",
        "locs_long",
        "braids",
        "cornrows",
        "bun",
        "long",
        "fade",
        "bald",
        "wrap",
        "hijab",
    ),
    "glasses": ("none", "round", "square"),
    "beard": ("none", "moustache", "stubble", "beard"),
    "earrings": ("none", "studs", "hoops"),
}
COLOURS = ("bg", "top", "skin", "hair_colour", "wrap")
AVATAR_KEYS = frozenset(CHOICES) | frozenset(COLOURS)
_HEX = re.compile(r"#[0-9A-Fa-f]{6}")

# Palettes the default face is drawn from (the maker offers the same ones).
SKIN = ("#F6D7C0", "#EBC09B", "#D9A06F", "#C17E4E", "#A0623A", "#7E4A2A", "#5E3620", "#452716")
HAIR = ("#1B1B1B", "#3B2416", "#6B4226", "#A0461F")
BG = ("#FFF1C7", "#CBEAE4", "#FBD8C4", "#E4DDF5", "#D8ECF7", "#F3E6CF", "#F5C242", "#B9D7C6")
TOP = ("#1C8174", "#C2410C", "#1B2240", "#F5C242", "#E5533D", "#7A5FC4", "#8DAA7B", "#F3E6CF")
WRAP = ("#C2410C", "#1C8174", "#7A5FC4", "#F5C242", "#E5533D", "#1B2240", "#D9667B", "#F3E6CF")
# A face nobody chose stays plain: no beard, glasses or earrings, and an everyday hairstyle.
_PLAIN_HAIR = ("short", "curly", "afro", "locs_short", "bun", "fade", "cornrows")


class AvatarOut(BaseModel):
    bg: str
    top: str
    skin: str
    face: str
    eyes: str
    brows: str
    mouth: str
    cheeks: str
    hair: str
    hair_colour: str
    wrap: str
    glasses: str
    beard: str
    earrings: str
    # one of Niamind's own accounts: the app shows our icon and a Team label. Decided by the handle, never stored
    ours: bool = False


def valid(key: str, value: object) -> bool:
    if not isinstance(value, str):
        return False
    if key in COLOURS:
        return bool(_HEX.fullmatch(value))
    return value in CHOICES.get(key, ())


def check(face: dict[str, Any]) -> dict[str, str]:
    """For saving: every key known and every value allowed, or ValueError. Colours are stored upper-case."""
    if set(face) - AVATAR_KEYS:
        raise ValueError("Unknown avatar option.")
    for k, v in face.items():
        if not valid(k, v):
            raise ValueError(f"That {k.replace('_', ' ')} is not one of the choices.")
    return {k: v.upper() if k in COLOURS else v for k, v in face.items()}


def plain(user_id: uuid.UUID) -> dict[str, str]:
    """The face someone gets before making their own: the same every time, made from their id."""
    s = hashlib.sha256(user_id.bytes).digest()

    def pick(seq: tuple[str, ...], i: int) -> str:
        return seq[s[i] % len(seq)]

    return {
        "bg": pick(BG, 0),
        "top": pick(TOP, 1),
        "skin": pick(SKIN, 2),
        "face": pick(CHOICES["face"], 3),
        "eyes": pick(CHOICES["eyes"], 4),
        "brows": "soft",
        "mouth": pick(("smile", "grin"), 5),
        "cheeks": "none",
        "hair": pick(_PLAIN_HAIR, 6),
        "hair_colour": pick(HAIR, 7),
        "wrap": pick(WRAP, 8),
        "glasses": "none",
        "beard": "none",
        "earrings": "none",
    }


def resolve(user_id: uuid.UUID, drawn: dict[str, Any] | None) -> AvatarOut:
    """The face to show: what they chose, with anything missing or not allowed taken from their plain face."""
    face = plain(user_id)
    for k, v in (drawn or {}).items():
        if k in AVATAR_KEYS and valid(k, v):
            face[k] = v
    return AvatarOut(**face)
