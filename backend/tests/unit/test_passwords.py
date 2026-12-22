import pytest

from app.security import passwords


def test_hash_and_verify_roundtrip() -> None:
    h = passwords.hash_password_sync("a fine long password")
    assert h.startswith("$argon2id$")
    assert passwords.verify_password_sync(h, "a fine long password")
    assert not passwords.verify_password_sync(h, "another password")


def test_verify_garbage_hash_is_false_not_error() -> None:
    assert passwords.verify_password_sync("not-a-hash", "whatever") is False


def test_hashes_are_salted() -> None:
    assert passwords.hash_password_sync("same password!") != passwords.hash_password_sync(
        "same password!"
    )


async def test_async_wrappers() -> None:
    h = await passwords.hash_password("async password ok")
    assert await passwords.verify_password(h, "async password ok")
    await passwords.burn_verify("anything")  # must not raise


@pytest.mark.parametrize(
    ("password", "fragment"),
    [
        ("short", "at least 10"),
        ("x" * 129, "at most 128"),
        ("password123", "easy to guess"),
        ("aaaaaaaaaaaa", "easy to guess"),
        ("myquietfox-secret", "handle"),
        ("amara.k-is-me-1", "email"),
    ],
)
def test_password_problems(password: str, fragment: str) -> None:
    msg = passwords.password_problem(password, email="amara.k@example.com", handle="quietfox")
    assert msg is not None
    assert fragment in msg


def test_good_password_passes() -> None:
    assert (
        passwords.password_problem("correct horse battery", email="a@b.com", handle="fox") is None
    )


def test_handle_regex_and_reserved() -> None:
    assert passwords.HANDLE_RE.match("quiet_fox1")
    assert not passwords.HANDLE_RE.match("Quiet Fox")
    assert not passwords.HANDLE_RE.match("ab")
    assert "admin" in passwords.RESERVED_HANDLES


def test_only_niamind_can_sound_like_niamind() -> None:
    for h in ("niamind", "niamind_official", "niamindhq", "niamind_ug", "the_niamind_team"):
        assert passwords.is_kept(h), h
    for h in ("n1amind", "nlamind", "nia_mind", "niarnind", "niamindofficia1"):  # look-alikes
        assert passwords.is_kept(h), h
    for h in ("quiet_fox1", "mindful", "niamh", "nia", "calm_mind", "tania_mina", "tania_mindaye"):
        assert not passwords.is_kept(h), h
    assert not passwords.HANDLE_RE.match("niamind.ug")  # no dots in handles at all


def test_names_that_read_as_niamind() -> None:
    for n in (
        "Niamind",
        "Niamind Team",
        "NIAMIND support",
        "Nia Mind",
        "N i a m i n d",
        "N1amind",
        "Nlamind",
        "Níamind",
        "Nіаmind",  # with Cyrillic letters
        "Niarnind",
        "The.Niamind",
        "nia-mind",
    ):
        assert passwords.sounds_like_us(n), n
    for n in (
        "Tania Mindaye",
        "Sonia Mindful",
        "Nia",
        "Nia Mindaye",
        "Niamh",
        "Quiet Fox",
        "ニア",
        "",
    ):
        assert not passwords.sounds_like_us(n), n
