"""The codes an authenticator app shows: checked against the examples in the standard (RFC 6238)."""

import base64

import pytest

from app.security import totp

RFC = base64.b32encode(b"12345678901234567890").decode()


@pytest.mark.parametrize(
    ("at", "code"),
    [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (20000000000, "353130")],
)
def test_the_standards_own_examples(at: int, code: str) -> None:
    assert totp.code_at(RFC, at // 30) == code


def test_a_clock_a_little_off_is_fine_and_a_code_works_once() -> None:
    now = 1_800_000_015.0
    here = int(now // 30)
    for step in (here - 1, here, here + 1):
        assert totp.matching_step(RFC, totp.code_at(RFC, step), now=now) == step
    assert totp.matching_step(RFC, totp.code_at(RFC, here - 2), now=now) is None
    assert totp.matching_step(RFC, totp.code_at(RFC, here), after=here, now=now) is None


def test_secrets_are_locked_to_their_owner() -> None:
    locked = totp.lock(RFC, "a")
    assert RFC not in locked
    assert totp.unlock(locked, "a") == RFC
    assert totp.unlock(locked, "b") is None


def test_backup_codes_are_easy_to_read_and_all_different() -> None:
    codes = totp.new_backup_codes()
    assert len(set(codes)) == 10
    assert not set("".join(codes)) & set("01iluov")
