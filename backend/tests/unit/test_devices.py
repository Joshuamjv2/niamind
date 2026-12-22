"""What a phone or browser is called, and how emails are written."""

import pytest

from app.mail_look import Box, Button, Code, write
from app.modules.accounts.devices import describe

KHTML = "AppleWebKit/537.36 (KHTML, like Gecko)"


@pytest.mark.parametrize(
    ("ua", "name", "kind"),
    [
        (f"Mozilla/5.0 (Windows NT 10.0; Win64; x64) {KHTML} Chrome/140.0 Safari/537.36", "Chrome on Windows", "computer"),
        (f"Mozilla/5.0 (Windows NT 10.0) {KHTML} Chrome/140.0 Safari/537.36 Edg/140.0", "Edge on Windows", "computer"),
        ("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1 Version/19.0 Mobile/15E Safari/604.1", "Safari on iPhone", "phone"),
        ("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) CriOS/140.0 Mobile/15E Safari/604.1", "Chrome on iPhone", "phone"),
        (f"Mozilla/5.0 (Linux; Android 15; SM-A146) {KHTML} SamsungBrowser/28.0 Chrome/130.0 Mobile Safari/537.36", "Samsung Internet on Android", "phone"),
        (f"Mozilla/5.0 (Linux; Android 15) {KHTML} Chrome/140.0 Safari/537.36", "Chrome on Android tablet", "tablet"),
        ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Mac", "computer"),
        ("curl/8.0", "A device we don't recognise", "computer"),
        (None, "A device we don't recognise", "computer"),
    ],
)  # fmt: skip
def test_names(ua: str | None, name: str, kind: str) -> None:
    assert describe(ua) == (name, kind)


def test_an_email_comes_out_twice_and_nobodys_words_become_code() -> None:
    m = write(
        "a@b.c",
        "Subject",
        "A <b>title</b>",
        Code("123456"),
        Box("Chrome", "today"),
        Button("Go", "https://x.test/?a=1&b=2"),
        hi="<script>",
    )
    assert m.html is not None
    assert "<script>" not in m.html and "&lt;script&gt;" in m.html
    assert "<b>title" not in m.html
    assert 'href="https://x.test/?a=1&amp;b=2"' in m.html
    assert m.body.startswith(
        "Hi <script>,\n\nYour code: 123456\n\nChrome\ntoday\n\nGo: https://x.test/"
    )
    assert "<table" not in m.body
