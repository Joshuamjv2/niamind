import pytest
from pydantic import ValidationError

from app.modules.accounts.schemas import ProfilePatch, SignupIn


def _signup(**over: object) -> SignupIn:
    base: dict[str, object] = {
        "email": " Amara@Example.COM ",
        "password": "x" * 12,
        "handle": " Quiet_Fox ",
        "adult_18": True,
    }
    return SignupIn(**{**base, **over})


def test_email_and_handle_are_normalised() -> None:
    s = _signup()
    assert s.email == "amara@example.com"
    assert s.handle == "quiet_fox"


@pytest.mark.parametrize("handle", ["ab", "has space", "UPPER-dash", "x" * 21, "emoji😀"])
def test_bad_handles(handle: str) -> None:
    with pytest.raises(ValidationError):
        _signup(handle=handle)


def test_must_be_adult() -> None:
    with pytest.raises(ValidationError):
        _signup(adult_18=False)


def test_unknown_fields_rejected() -> None:
    with pytest.raises(ValidationError):
        _signup(is_staff=True)


def test_profile_patch_limits() -> None:
    assert ProfilePatch(bio="Here quietly.").bio == "Here quietly."
    with pytest.raises(ValidationError):
        ProfilePatch(bio="x" * 81)
    with pytest.raises(ValidationError):
        ProfilePatch(about="x" * 301)
    with pytest.raises(ValidationError):
        ProfilePatch(display_name="<script>")
    with pytest.raises(ValidationError):
        ProfilePatch(avatar_drawn={"evil": "x"})
    with pytest.raises(ValidationError):
        ProfilePatch(avatar_drawn={"bg": "x" * 33})
    with pytest.raises(ValidationError):
        ProfilePatch(avatar_drawn={"hair": "#1B1B1B"})  # the old shape, where hair was a colour
    face = ProfilePatch(avatar_drawn={"hair": "locs", "hair_colour": "#1b1b1b"}).avatar_drawn
    assert face == {"hair": "locs", "hair_colour": "#1B1B1B"}
