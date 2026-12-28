"""How every email looks: the logo, one card, big readable words, one button at most.

Each email is written once, as a few parts, and comes out twice: designed, and as plain words for email apps
that don't show designs. Email apps understand little, so this is old-fashioned on purpose: tables, inline
styles, no web fonts, and nothing that breaks when pictures are off.
"""

from dataclasses import dataclass
from html import escape

from app.config import get_settings
from app.mailer import Mail

INK, PAPER, CREAM, BUTTER, TEAL, MUTED = (
    "#1B2240",
    "#FFFDF8",
    "#FCF4E7",
    "#FFF1C7",
    "#1C8174",
    "#4B5170",
)
FONT = "font-family:Figtree,'Segoe UI',Helvetica,Arial,sans-serif"


@dataclass(frozen=True)
class Code:
    """Six digits to type in the app, big enough to read at a glance."""

    digits: str


@dataclass(frozen=True)
class Box:
    """The thing the email is about, set apart: a device and when, say."""

    title: str
    line: str


@dataclass(frozen=True)
class Button:
    label: str
    url: str


@dataclass(frozen=True)
class Small:
    text: str
    link: str = ""  # words to tap after it, and where they go
    url: str = ""


Part = str | Code | Box | Button | Small


def app_url(path: str) -> str:
    return get_settings().frontend_url.rstrip("/") + path


def _plain(p: Part) -> str:
    match p:
        case str():
            return p
        case Code(digits):
            return f"Your code: {digits}"
        case Box(title, line):
            return f"{title}\n{line}"
        case Button(label, url):
            return f"{label}: {url}"
        case Small(text, link, url):
            return f"{text} {link}: {url}" if url else text


def _designed(p: Part) -> str:
    match p:
        case str():
            words = escape(p).replace("\n", "<br>")
            return (
                f'<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:{INK}">{words}</p>'
            )
        case Code(digits):
            return (
                f'<p style="margin:4px 0 18px;padding:16px 8px;background:{BUTTER};border-radius:16px;'
                f"text-align:center;font-size:34px;line-height:1.1;font-weight:700;letter-spacing:8px;"
                f'color:{INK}">{escape(digits)}</p>'
            )
        case Box(title, line):
            return (
                f'<p style="margin:4px 0 18px;padding:14px 16px;background:{BUTTER};border-radius:16px;'
                f'font-size:16px;line-height:1.4;color:{INK}"><b>{escape(title)}</b><br>'
                f'<span style="font-size:15px;color:{MUTED}">{escape(line)}</span></p>'
            )
        case Button(label, url):
            # a table cell carries the colour, so Outlook draws a real button too
            return (
                '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 14px">'
                f'<tr><td align="center" bgcolor="{TEAL}" style="border-radius:99px;border:2px solid {INK}">'
                f'<a href="{escape(url)}" style="display:block;padding:13px 20px;font-size:16px;line-height:1.3;'
                f'font-weight:700;color:#FFFFFF;text-decoration:none">{escape(label)}</a></td></tr></table>'
            )
        case Small(text, link, url):
            tap = (
                f' <a href="{escape(url)}" style="color:{MUTED}">{escape(link)}</a>' if url else ""
            )
            return f'<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:{MUTED}">{escape(text)}{tap}</p>'


def write(
    to: str, subject: str, title: str, *parts: Part, hi: str | None = None, sign: str = "Niamind"
) -> Mail:
    """An email from its parts. `title` heads the card; `hi` greets someone by name."""
    said: list[Part] = [f"Hi {hi},", *parts] if hi else list(parts)
    body = "\n\n".join([*(_plain(p) for p in said), sign]) + "\n"
    logo = escape(app_url("/email-logo.png"))
    inner = "".join(_designed(p) for p in said)
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background:{CREAM};{FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="{CREAM}">
<tr><td align="center" style="padding:26px 14px 34px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;{FONT}">
<tr><td style="padding:0 6px 18px"><img src="{logo}" width="135" height="30" alt="niamind" style="display:block;border:0;font-size:26px;font-weight:700;color:{INK}"></td></tr>
<tr><td bgcolor="{PAPER}" style="border:2px solid {INK};border-radius:22px;padding:24px 22px 12px;{FONT}">
<h1 style="margin:0 0 14px;font-size:25px;line-height:1.18;color:{INK}">{escape(title)}</h1>
{inner}
</td></tr>
<tr><td style="padding:16px 8px 0;font-size:14px;line-height:1.5;color:{MUTED}">{escape(sign)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""
    return Mail(to=to, subject=subject, body=body, html=html)
