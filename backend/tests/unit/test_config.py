import pytest
from pydantic import ValidationError

from app.config import Settings


def test_cors_origins_from_comma_list() -> None:
    s = Settings(cors_origins="http://a.com, http://b.com")
    assert s.cors_origins == ["http://a.com", "http://b.com"]


def test_production_requires_real_secret_and_secure_cookie() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="production", secret_key="change-me-" + "x" * 30, cookie_secure=True)
    with pytest.raises(ValidationError):
        Settings(app_env="production", secret_key="x" * 40, cookie_secure=False)
    ok = Settings(
        app_env="production", secret_key="x" * 40, cookie_secure=True, media_storage="disabled"
    )
    assert ok.docs_enabled is False


def test_secret_key_must_be_long() -> None:
    with pytest.raises(ValidationError):
        Settings(secret_key="short")
