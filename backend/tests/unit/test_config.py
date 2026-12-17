from typing import Any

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
        app_env="production",
        secret_key="x" * 40,
        cookie_secure=True,
        media_storage="disabled",
        cors_origins="https://app.niamind.com",
    )
    assert ok.docs_enabled is False
    assert ok.site_url == "https://niamind.com"  # public space pages live on the website


def test_production_refuses_placeholder_keys_and_plain_http_origins() -> None:
    base: dict[str, Any] = {
        "app_env": "production",
        "cookie_secure": True,
        "media_storage": "disabled",
    }
    for placeholder in ("your_secret_key_here_" + "x" * 20, "an-example-key-" + "x" * 30):
        with pytest.raises(ValidationError):
            Settings(**base, secret_key=placeholder, cors_origins="https://app.niamind.com")
    with pytest.raises(ValidationError):
        Settings(**base, secret_key="x" * 40, cors_origins="http://app.niamind.com")


def test_secret_key_must_be_long() -> None:
    with pytest.raises(ValidationError):
        Settings(secret_key="short")
