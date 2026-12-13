"""Throw-away email domains. A short list of the common ones; replace with a maintained list later."""

DISPOSABLE_DOMAINS = frozenset(
    [
        "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org",
        "guerrillamailblock.com", "sharklasers.com", "grr.la", "10minutemail.com",
        "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net",
        "throwawaymail.com", "yopmail.com", "yopmail.net", "yopmail.fr", "trashmail.com",
        "trashmail.net", "trashmail.de", "getnada.com", "nada.email", "maildrop.cc",
        "dispostable.com", "fakeinbox.com", "mailnesia.com", "mintemail.com", "mohmal.com",
        "mytemp.email", "spamgourmet.com", "tempinbox.com", "tempr.email", "discard.email",
        "emailondeck.com", "burnermail.io", "inboxkitten.com", "mailcatch.com", "moakt.com",
        "tmail.ws", "tmpmail.org", "tmpmail.net", "33mail.com", "anonbox.net", "byom.de",
        "dropmail.me", "emltmp.com", "fakemail.net", "luxusmail.org", "mail-temporaire.fr",
        "mailtemp.net", "spambox.us", "spam4.me", "temporary-mail.net", "wegwerfmail.de",
        "armyspy.com", "cuvox.de", "dayrep.com", "einrot.com", "fleckens.hu", "gustr.com",
        "jourrapide.com", "rhyta.com", "superrito.com", "teleworm.us",
    ]
)  # fmt: skip


def is_disposable(email: str) -> bool:
    domain = email.rsplit("@", 1)[-1].lower().strip()
    parts = domain.split(".")
    # match the domain itself and any subdomain of it (a.b.mailinator.com)
    return any(".".join(parts[i:]) in DISPOSABLE_DOMAINS for i in range(len(parts)))
