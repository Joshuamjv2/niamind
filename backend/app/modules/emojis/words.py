"""How a made emoji is written in text, and the same text without the codes."""

import re

NAME_MAX = 24
CODE = "[a-z0-9]{6}"
TOKEN = re.compile(rf":([^\s:~]{{1,{NAME_MAX}}})~({CODE}):")


def tidy_name(v: str) -> str:
    """Letters and digits of any language, with single dashes between words: "Mama's tea" is mamas-tea."""
    v = re.sub(r"['’]", "", v.strip().lower())
    v = re.sub(r"[^\w]+|_+", "-", v)
    return v.strip("-")[:NAME_MAX].strip("-")


def is_usual(v: str) -> bool:
    """One emoji, not words: a few characters with none a letter, digit or space (a keycap's digit aside)."""
    if not v or len(v) > 16 or v.isascii():
        return False
    rest = v[1:] if v.endswith("\u20e3") else v
    return not any(c.isalnum() or c.isspace() for c in rest)


def plain(text: str) -> str:
    """For where pictures can't show: a shared page, its preview picture."""
    return TOKEN.sub(r":\1:", text)
