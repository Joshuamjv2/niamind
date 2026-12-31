import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

from app.modules.accounts.avatar import AvatarOut
from app.modules.accounts.avatar import check as check_face
from app.security.passwords import HANDLE_RE
from app.timezones import known_zone


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


Handle = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=40)
]
Password = Annotated[str, Field(min_length=1, max_length=128)]  # policy is checked in the service
Code = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6}$")]
Email = Annotated[EmailStr, Field(max_length=254)]
BotToken = Annotated[
    str, Field(max_length=2048)
]  # Cloudflare Turnstile answer, when it is switched on


def _norm_email(v: str) -> str:
    return str(v).strip().lower()


def _check_adult(v: bool) -> bool:
    if v is not True:
        raise ValueError("Niamind is for people who are 18 or older.")
    return v


def _check_handle(v: str) -> str:
    if not HANDLE_RE.match(v):
        raise ValueError("Handles are 3 to 20 characters: letters, numbers and underscores.")
    return v


def _check_plain_name(v: str | None) -> str | None:
    if v is not None and re.search(r"[\x00-\x1f\x7f<>]", v):
        raise ValueError("Please use plain characters in your name.")
    return v


class SignupIn(Strict):
    email: Email
    password: Password
    handle: Handle
    display_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None
    ) = None
    adult_18: bool
    terms_version: str | None = Field(default=None, max_length=40)
    turnstile_token: BotToken | None = None

    _email = field_validator("email", mode="after")(_norm_email)

    _adult = field_validator("adult_18")(_check_adult)
    _handle = field_validator("handle")(_check_handle)
    _name = field_validator("display_name")(_check_plain_name)


class LoginIn(Strict):
    email: Email
    password: Password
    turnstile_token: BotToken | None = None  # not asked for any more; older apps may still send it
    keep: bool = False  # an account that's being deleted: keep it after all

    _email = field_validator("email", mode="after")(_norm_email)


class ChangePasswordIn(Strict):
    current_password: Password
    new_password: Password


class ForgotIn(Strict):
    email: Email
    turnstile_token: BotToken | None = None  # not asked for any more; older apps may still send it

    _email = field_validator("email", mode="after")(_norm_email)


class ResetIn(Strict):
    email: Email
    code: Code
    new_password: Password

    _email = field_validator("email", mode="after")(_norm_email)


class CorrectEmailIn(Strict):
    email: Email

    _email = field_validator("email", mode="after")(_norm_email)


class VerifyEmailIn(Strict):
    code: Code


class ProfilePatch(Strict):
    display_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None
    ) = None
    bio: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    link: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    about: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    avatar_drawn: dict[str, str] | None = None
    posts_shareable: bool | None = None
    # where they are, from their phone: when their letters come, when it's night there
    timezone: Annotated[str, StringConstraints(max_length=64)] | None = None

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, v: str | None) -> str | None:
        if v is not None and not known_zone(v):
            raise ValueError("That isn't a time zone we know.")
        return v

    @field_validator("display_name", "bio", "about")
    @classmethod
    def _plain_text(cls, v: str | None) -> str | None:
        if v is not None and re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f<>]", v):
            raise ValueError("Please use plain text only.")
        return v

    @field_validator("link")
    @classmethod
    def _link(cls, v: str | None) -> str | None:
        return None if v is None else clean_link(v)

    @field_validator("avatar_drawn")
    @classmethod
    def _avatar(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return v
        return check_face(v)


def clean_link(v: str) -> str:
    """One plain web address. "example.com" becomes "https://example.com"; nothing but http(s)."""
    if not v:
        return ""
    if not re.match(r"^https?://", v, re.I):
        v = "https://" + v
    if not re.match(r"^https?://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:\d+)?([/?#][^\s<>\"]*)?$", v):
        raise ValueError("That doesn't look like a web address.")
    return v


class ProfileOut(BaseModel):
    bio: str
    about: str
    link: str = ""
    avatar_drawn: dict[str, Any] | None
    avatar: AvatarOut  # the face shown to everyone: what they made, or their plain face until then
    posts_shareable: bool = True  # others may share your posts outside Niamind


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    email_verified: bool
    handle: str
    display_name: str
    profile: ProfileOut
    timezone: str
    is_staff: bool = False  # the Niamind team: can set up spaces and put people in charge of them


class AuthOut(BaseModel):
    access_token: str
    expires_in: int
    user: UserOut


class CodeNextOut(BaseModel):
    """The password was right. This account also needs the 6 digits: POST /v1/auth/two-step/sign-in."""

    two_step: bool = True


class EndSessionsIn(BaseModel):
    ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


class SessionOut(BaseModel):
    id: uuid.UUID
    name: str  # "Chrome on Windows"
    kind: Literal["phone", "tablet", "computer"]
    last_at: datetime
    here: bool


class TwoStepOut(BaseModel):
    on: bool
    open: bool  # this session gave its code in the last 30 days
    codes_left: int


class TwoStepStartIn(Strict):
    code: Annotated[str, Field(max_length=20)] | None = None  # when it's on already (a new phone)


class TwoStepStartOut(BaseModel):
    secret: str
    uri: str
    qr: list[str]  # the square code, a row of 0s and 1s per line


class TwoStepCodeIn(Strict):
    code: Annotated[str, Field(min_length=6, max_length=20)]
    trust: bool = False  # don't ask on this device for 30 days


class TwoStepConfirmOut(BaseModel):
    auth: AuthOut
    codes: list[str]  # only the first time; shown once


class BackupCodesOut(BaseModel):
    codes: list[str]


class MessageOut(BaseModel):
    message: str


class HandleCheckOut(BaseModel):
    handle: str
    available: bool
    reason: str | None = None


class OAuthCompleteIn(Strict):
    handle: Handle
    display_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None
    ) = None
    adult_18: bool
    terms_version: str | None = Field(default=None, max_length=40)
    turnstile_token: BotToken | None = None

    _adult = field_validator("adult_18")(_check_adult)
    _handle = field_validator("handle")(_check_handle)
    _name = field_validator("display_name")(_check_plain_name)


class PendingOut(BaseModel):
    provider: str
    email: str


class ProviderOut(BaseModel):
    id: str
    name: str


class IdentityOut(BaseModel):
    provider: str
    email: str | None


class IdentitiesOut(BaseModel):
    has_password: bool
    identities: list[IdentityOut]


class LinkStartOut(BaseModel):
    url: str
