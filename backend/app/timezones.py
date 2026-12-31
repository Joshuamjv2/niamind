"""People's own time zones: when their post arrives, when it's night where they are."""

from datetime import timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

KAMPALA = timezone(timedelta(hours=3), "Africa/Kampala")


def known_zone(name: str) -> bool:
    try:
        ZoneInfo(name)
    except (OSError, ValueError, ZoneInfoNotFoundError):
        return False
    return True


def zone(name: str | None) -> tzinfo:
    """The person's time zone. Never fails: an unknown name, or a machine without time zone data (Windows without
    the tzdata package), falls back to Kampala's fixed +03:00."""
    for key in (name, "Africa/Kampala"):
        if not key:
            continue
        try:
            return ZoneInfo(key)
        except (KeyError, ValueError, ZoneInfoNotFoundError):
            continue
    return KAMPALA
