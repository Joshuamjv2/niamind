"""`python -m app.cli email-test you@example.com`: one of every email, and an honest report."""

import pytest

from app import cli, mailer
from app.mailer import Mail


class Flaky:
    def __init__(self) -> None:
        self.sent: list[Mail] = []

    async def send(self, mail: Mail) -> None:
        if "password was changed" in mail.subject:
            raise ConnectionRefusedError("smtp said no")
        self.sent.append(mail)


async def test_every_email_is_tried_and_failures_are_reported(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    flaky = Flaky()
    monkeypatch.setattr(mailer, "get_mailer", lambda: flaky)
    assert await cli._email_test("joshua@example.com") == 1
    out = capsys.readouterr().out
    assert "FAILED  Your Niamind password was changed: ConnectionRefusedError: smtp said no" in out
    assert "1 of 12 failed" in out
    assert len(flaky.sent) == 11 and all(m.subject.startswith("[test] ") for m in flaky.sent)
    assert all(m.to == "joshua@example.com" for m in flaky.sent)
