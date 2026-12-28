"""Outgoing email. `console` just logs (development and tests); `smtp` sends for real."""

import logging
from dataclasses import dataclass
from email.message import EmailMessage
from functools import lru_cache
from typing import Protocol

import aiosmtplib

from app.config import get_settings

log = logging.getLogger("niamind.mail")


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    body: str  # plain words
    html: str | None = None  # the same, designed (see mail_look.py)
    unsubscribe: str | None = (
        None  # for mail nobody signed up for: a page that stops it with one POST
    )


class Mailer(Protocol):
    async def send(self, mail: Mail) -> None: ...


class ConsoleMailer:
    """Prints the email to the log. Keeps a copy in `outbox` so tests can read the code."""

    def __init__(self) -> None:
        self.outbox: list[Mail] = []

    async def send(self, mail: Mail) -> None:
        self.outbox.append(mail)
        log.info("EMAIL to=%s subject=%s\n%s", mail.to, mail.subject, mail.body)


class SmtpMailer:
    async def send(self, mail: Mail) -> None:
        s = get_settings()
        msg = EmailMessage()
        msg["From"] = s.email_from
        msg["To"] = mail.to
        msg["Subject"] = mail.subject
        if mail.unsubscribe:
            msg["List-Unsubscribe"] = f"<{mail.unsubscribe}>"
            msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
        msg.set_content(mail.body)
        if mail.html:
            msg.add_alternative(mail.html, subtype="html")
        await aiosmtplib.send(
            msg,
            hostname=s.smtp_host,
            port=s.smtp_port,
            username=s.smtp_user,
            password=s.smtp_password,
            start_tls=s.smtp_starttls,
        )


@lru_cache
def _mailer() -> Mailer:
    return SmtpMailer() if get_settings().email_backend == "smtp" else ConsoleMailer()


def get_mailer() -> Mailer:
    return _mailer()


async def send_quietly(mailer: Mailer, mail: Mail) -> None:
    """Used from background tasks: a failed email is logged, never raised to the person."""
    try:
        await mailer.send(mail)
    except Exception:
        log.exception("could not send email to %s", mail.to)
