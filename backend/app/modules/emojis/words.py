"""How a made emoji is written in text, and the same text without the codes."""

import re

NAME_MAX = 24
CODE = "[a-z0-9]{6}"
TOKEN = re.compile(rf":([^\s:~]{{1,{NAME_MAX}}})~({CODE}):")
# where pictures live, and what may join them: a joiner, "show it in colour", and a flag's letters
PICTURE = re.compile(
    "[\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u21aa\u231a-\u23ff\u24c2\u25aa-\u27bf"
    "\u2934-\u2935\u2b05-\u2b55\u3030\u303d\u3297\u3299\U0001f000-\U0001faff]"
)
JOINS = "\u200d\ufe0f" + "".join(chr(c) for c in range(0xE0020, 0xE0080))


def tidy_name(v: str) -> str:
    """Letters and digits of any language, with single dashes between words: "Mama's tea" is mamas-tea."""
    v = re.sub(r"['’]", "", v.strip().lower())
    v = re.sub(r"[^\w]+|_+", "-", v)
    return v.strip("-")[:NAME_MAX].strip("-")


def is_usual(v: str) -> bool:
    """One emoji, not words or signs: its pictures, and the invisible marks that join them."""
    if not v or len(v) > 16:
        return False
    if v.endswith("\u20e3"):  # a keycap: 1️⃣
        return v[0] in "0123456789#*" and v[1:-1] in ("", "\ufe0f")
    return bool(PICTURE.match(v)) and not PICTURE.sub("", v).strip(JOINS)


def plain(text: str) -> str:
    """For where pictures can't show: a shared page, its preview picture."""
    return TOKEN.sub(r":\1:", text)
