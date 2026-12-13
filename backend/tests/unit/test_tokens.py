import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.config import get_settings
from app.security import tokens


def test_access_token_roundtrip() -> None:
    uid = uuid.uuid4()
    token, ttl = tokens.create_access_token(uid, 3)
    claims = tokens.decode_access_token(token)
    assert claims.user_id == uid
    assert claims.version == 3
    assert ttl == get_settings().access_token_minutes * 60


def test_expired_token_rejected() -> None:
    past = datetime.now(UTC) - timedelta(hours=1)
    token, _ = tokens.create_access_token(uuid.uuid4(), now=past)
    with pytest.raises(tokens.InvalidToken):
        tokens.decode_access_token(token)


def test_tampered_or_foreign_token_rejected() -> None:
    token, _ = tokens.create_access_token(uuid.uuid4())
    with pytest.raises(tokens.InvalidToken):
        tokens.decode_access_token(token[:-2] + "xx")
    foreign = jwt.encode(
        {"sub": str(uuid.uuid4()), "exp": 9999999999, "iat": 1, "jti": "x"},
        "other-key-other-key-other-key-12",
        algorithm="HS256",
    )
    with pytest.raises(tokens.InvalidToken):
        tokens.decode_access_token(foreign)


def test_alg_none_rejected() -> None:
    unsigned = jwt.encode(
        {"sub": str(uuid.uuid4()), "exp": 9999999999, "iat": 1, "jti": "x", "typ": "access"},
        None,  # type: ignore[arg-type]
        algorithm="none",
    )
    with pytest.raises(tokens.InvalidToken):
        tokens.decode_access_token(unsigned)


def test_wrong_type_rejected() -> None:
    s = get_settings()
    token = jwt.encode(
        {"sub": str(uuid.uuid4()), "exp": 9999999999, "iat": 1, "jti": "x", "typ": "refresh"},
        s.secret_key,
        algorithm=s.jwt_algorithm,
    )
    with pytest.raises(tokens.InvalidToken):
        tokens.decode_access_token(token)


def test_refresh_tokens_are_random_and_hashed() -> None:
    raw1, h1 = tokens.new_refresh_token()
    raw2, h2 = tokens.new_refresh_token()
    assert raw1 != raw2
    assert h1 != raw1
    assert tokens.hash_refresh_token(raw1) == h1
    assert len(raw1) >= 43  # 256 bits


def test_codes() -> None:
    code = tokens.new_code()
    assert len(code) == 6
    assert code.isdigit()
    h = tokens.hash_code("a@b.com", "reset_password", code)
    assert tokens.codes_match(h, "a@b.com", "reset_password", code)
    assert not tokens.codes_match(
        h, "a@b.com", "reset_password", "000000" if code != "000000" else "111111"
    )
    assert not tokens.codes_match(h, "other@b.com", "reset_password", code)
    assert not tokens.codes_match(h, "a@b.com", "verify_email", code)
