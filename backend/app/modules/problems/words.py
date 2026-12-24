"""Plain words for what broke, so the team doesn't have to read code to know what it is."""

import re

# what our own log lines are about: the start of the line, a title, where
_LINES = (
    ("database backup failed", "The backup failed", "Every night"),
    ("sending notifications failed", "Phone notifications can’t be sent", ""),
    ("a notification could not be sent", "Phone notifications can’t be sent", ""),
    ("a notification was refused", "Phone notifications are being refused", ""),
    ("housekeeping failed", "The tidy-up job failed", "Every few minutes"),
    ("processing photo", "Photos can’t be prepared", "Adding a photo"),
    ("could not remove raw upload", "Old uploads can’t be deleted", ""),
    ("could not delete", "Old recordings can’t be deleted", ""),
    ("readiness: database", "The database stopped answering", ""),
    ("readiness: redis", "Redis stopped answering", ""),
    ("rate limiter unavailable", "Redis stopped answering", ""),
    ("redis unavailable", "Redis stopped answering", ""),
    ("could not send email", "Emails can’t be sent", ""),
    ("the team could not be emailed", "Emails can’t be sent", ""),
    ("unusually many sign-ups", "Many more people than usual are signing up", "Signing up"),
    ("oauth", "Signing in with Google or Apple failed", ""),
    ("turnstile", "The “are you human” check failed", "Signing up"),
)

# what someone was doing: the first that matches wins
_DOING = (
    (r"POST /v1/auth/signup", "Signing up"),
    (r"\w+ /v1/auth/oauth", "Signing in with Google or Apple"),
    (r"\w+ /v1/auth/two-step", "Two-step sign-in"),
    (r"POST /v1/auth/password", "Changing a password"),
    (r"POST /v1/auth/email", "Checking an email address"),
    (r"POST /v1/auth/log", "Signing in or out"),
    (r"\w+ /v1/auth", "Staying signed in"),
    (r"\w+ /v1/admin", "The Team page"),
    (r"\w+ /v1/journal", "The copy of the journal"),
    (r"POST /v1/voice|POST /v1/me/room/voice", "Sending a voice note"),
    (r"\w+ /v1/media", "Adding a photo"),
    (r"\w+ /v1/me/room|\w+ /v1/rooms", "Rooms"),
    (r"\w+ .*/album", "The album"),
    (r"\w+ .*/comments", "Comments"),
    (r"\w+ .*/search|GET /v1/people$|GET /v1/people/close", "Search"),
    (r"\w+ .*/share|\w+ .*/sen[dt]", "Sharing a post"),
    (r"POST /v1/posts$", "Posting"),
    (r"GET /v1/feed", "The feed"),
    (r"\w+ .*/(posts|kept)", "Posts"),
    (r"\w+ .*/reports?", "Reporting"),
    (r"\w+ .*/(letters|stamps)", "Letters"),
    (r"\w+ .*/circle", "Friends"),
    (r"\w+ .*/people", "Someone’s profile"),
    (r"\w+ /v1/updates", "Updates"),
    (r"\w+ /v1/push", "Phone notifications"),
    (r"\w+ .*/(topics|interests)", "Interests"),
    (r"\w+ /p/", "The public pages"),
    (r"\w+ .*/spaces", "Spaces"),
    (r"\w+ /v1/me", "Your own profile"),
)

SCREENS = {
    "/_app/": "home",
    "/_app/album": "album",
    "/_app/circle": "circle",
    "/_app/journal": "journal",
    "/_app/out-there": "out there",
    "/_app/people": "profile",
    "/_app/posts": "post",
    "/_app/profile": "profile",
    "/_app/rooms": "room",
    "/_app/search": "search",
    "/_app/sent": "shared post",
    "/_app/settings": "settings",
    "/_app/space": "space",
    "/_app/spaces": "spaces",
    "/_app/team": "Team",
    "/_app/updates": "updates",
    "/auth": "sign-in",
    "/join": "join",
    "/letters": "letter",
    "/welcome": "welcome",
}


def of_line(line: str) -> tuple[str, str] | None:
    return next(((title, place) for start, title, place in _LINES if line.startswith(start)), None)


def of_request(request: str) -> str:
    """ "POST /v1/posts" → "Posting failed"."""
    doing = next((d for rx, d in _DOING if re.match(rx, request)), None)
    return f"{doing} failed" if doing else "A request failed"


def of_screen(screen: str, crashed: bool) -> str:
    """The app sends its own name for a screen; one we don't know is just "the app"."""
    parts = screen.split("/")
    known = (
        SCREENS.get(screen)
        or SCREENS.get("/".join(parts[:3]))
        or SCREENS.get("/".join(parts[:2]).split(".")[0])
    )
    where = f"he {known} screen" if known else "he app"
    return f"T{where} crashed" if crashed else f"Something went wrong on t{where}"
