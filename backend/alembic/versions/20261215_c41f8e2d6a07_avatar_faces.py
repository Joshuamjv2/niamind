"""drawn faces: turn avatars saved in the old shape into the nearest new face

Revision ID: c41f8e2d6a07
Revises: b7e2c4a91d30
Create Date: 2026-12-15 14:40:00

The old avatar was bg, skin, hair (a colour), shirt and style. The new face keeps those colours
(hair becomes hair_colour, shirt becomes top) and the hairstyle; every other part starts plain.
The rules are written out here, not imported, so this migration keeps working when the app changes.
"""

import json
import re
from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa

from alembic import op

revision: str = "c41f8e2d6a07"
down_revision: str | Sequence[str] | None = "b7e2c4a91d30"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_HEX = re.compile(r"#[0-9A-Fa-f]{6}")
_OLD_KEYS = {"look", "shirt", "style", "extra"}
_STYLES = ("short", "long", "bun", "curly")


def _is_old(d: dict[str, Any]) -> bool:
    hair = d.get("hair")
    return bool(set(d) & _OLD_KEYS) or (isinstance(hair, str) and hair.startswith("#"))


def _convert(old: dict[str, Any]) -> dict[str, str]:
    new: dict[str, str] = {}
    for old_key, key in (("bg", "bg"), ("skin", "skin"), ("hair", "hair_colour"), ("shirt", "top")):
        v = old.get(old_key)
        if isinstance(v, str) and _HEX.fullmatch(v):
            new[key] = v.upper()
    style = old.get("style")
    if isinstance(style, str) and style in _STYLES:
        new["hair"] = style
    elif isinstance(style, (str, int)) and str(style).isdigit():
        new["hair"] = _STYLES[int(style) % len(_STYLES)]
    return new


def upgrade() -> None:
    conn = op.get_bind()
    rows = conn.execute(
        sa.text("SELECT user_id, avatar_drawn FROM profiles WHERE avatar_drawn IS NOT NULL")
    ).all()
    for user_id, drawn in rows:
        if isinstance(drawn, dict) and _is_old(drawn):
            new = _convert(drawn)
            conn.execute(
                sa.text("UPDATE profiles SET avatar_drawn = CAST(:v AS jsonb) WHERE user_id = :id"),
                {"v": json.dumps(new) if new else None, "id": user_id},
            )


def downgrade() -> None:
    # The new faces still show with the old code (it falls back to each person's default), so there is
    # nothing to undo.
    pass
