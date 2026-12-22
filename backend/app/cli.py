"""Small admin commands:  python -m app.cli seed | porch | demo [--with HANDLE] | sweep | worker | backup | staff EMAIL [--remove] | two-step-off EMAIL | push-key

seed adds the 16 starter spaces and the porch (and puts back any starter space that was deleted).
push-key prints a new key for phone notifications, to put in .env once (it saves nothing itself).
porch adds only the porch, the always-open room: use it when you make your own spaces instead."""

import argparse
import asyncio
from datetime import UTC, datetime

from app.config import get_settings
from app.db import SessionLocal, engine
from app.modules.rooms.seed import seed_porch
from app.modules.spaces.seed import seed_spaces


async def _seed() -> None:
    async with SessionLocal() as db:
        added = await seed_spaces(db)
        porch = await seed_porch(db)
    await engine.dispose()
    print(
        # CI checks that a second run says "seed: 0 new" (seeding twice changes nothing)
        f"seed: {added} new or filled-in spaces; porch {'opened' if porch else 'already there'}"
    )


async def _porch() -> None:
    async with SessionLocal() as db:
        made = await seed_porch(db)
    await engine.dispose()
    print(f"porch: {'opened' if made else 'already there'}")


async def _demo(with_handle: str | None) -> None:
    from app.demo import DEMO_PASSWORD, PEOPLE, seed_demo

    async with SessionLocal() as db:
        await seed_spaces(db)
        await seed_porch(db)
        made = await seed_demo(db, with_handle)
    await engine.dispose()
    print(f"demo: {made['people']} people, {made['posts']} posts, {made['rooms']} live rooms added")
    if with_handle:
        print(f"  {with_handle} now has 3 friends, a friend request and a letter waiting")
    print(f"  sign in as any of them with the password: {DEMO_PASSWORD}")
    print("  " + ", ".join(f"{h}@demo.niamind.app" for h, _, _ in PEOPLE[:4]) + ", …")


async def _staff(email: str, remove: bool) -> None:
    """Put an account on the Niamind team (or take it off). Day to day, the team page in the app does this;
    use the command for the first team member, or to get back in if nobody on the team can sign in."""
    from sqlalchemy import func, select

    from app.modules.accounts.models import User
    from app.modules.teamlog import service as teamlog

    async with SessionLocal() as db:
        user = await db.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))
        if user is None:
            print(f"staff: no account with the email {email}")
        else:
            user.is_staff = not remove
            did = "took {person} off the team" if remove else "added {person} to the team"
            teamlog.note(db, None, did, person=user.id)
            await db.commit()
            print(
                f"staff: @{user.handle} is {'no longer' if remove else 'now'} on the Niamind team"
            )
    await engine.dispose()


async def _two_step_off(email: str) -> None:
    """The last way back in: a lost phone, no backup codes, and nobody on the team to reset it."""
    from sqlalchemy import func, select

    from app.modules.accounts import two_step
    from app.modules.accounts.models import User
    from app.modules.accounts.service import revoke_all
    from app.modules.teamlog import service as teamlog

    async with SessionLocal() as db:
        user = await db.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))
        if user is None:
            print(f"two-step-off: no account with the email {email}")
        else:
            await two_step.turn_off(db, user.id)
            teamlog.note(db, None, "turned off two-step sign-in for {person}", person=user.id)
            await revoke_all(db, user)
            await db.commit()
            print(
                f"two-step-off: @{user.handle} signs in with their password, then sets it up again"
            )
    await engine.dispose()


async def _sweep() -> None:
    from app.maintenance import run_once

    print(await run_once())
    await engine.dispose()


async def _email_test(to: str) -> int:
    """Send one of every email Niamind sends, through the real mail settings, and say which went.
    Codes in these are made up and work nowhere."""
    from app.mailer import Mail, get_mailer
    from app.modules.accounts import devices, two_step
    from app.modules.accounts.deps import ClientInfo
    from app.modules.accounts.models import User
    from app.modules.accounts.oauth_service import _linked_mail
    from app.modules.accounts.service import (
        code_mail,
        journal_lock_mail,
        password_changed_mail,
        reset_code_mail,
    )
    from app.modules.problems.models import Problem
    from app.modules.problems.service import problems_mail
    from app.modules.safety.removals import removed_mail
    from app.modules.safety.service import danger_mail, reach_out_mail
    from app.modules.spaces import approving

    s = get_settings()
    print(
        f"email-test: backend={s.email_backend} from={s.email_from} via {s.smtp_host}:{s.smtp_port}"
    )
    if s.email_backend != "smtp":
        print("  EMAIL_BACKEND is not smtp, so these only print here and nothing is sent.")
    someone = User(email=to, display_name="there", timezone="Africa/Kampala")
    broken = Problem(
        title="Photos can’t be prepared",
        place="Adding a photo",
        times=4,
        since=datetime.now(UTC),
    )
    windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36"
    mails = [
        code_mail(to, "123456"),
        reset_code_mail(to, "123456"),
        journal_lock_mail(to, "123456"),
        password_changed_mail(someone),
        _linked_mail(to, "google"),
        devices.new_device_mail(someone, ClientInfo(ip="", user_agent=windows)),
        two_step.on_mail(someone, moved=False),
        two_step.backup_used_mail(someone, 9),
        two_step.new_codes_mail(someone),
        two_step.reset_mail(someone, "Someone"),
        removed_mail(to, "there", "Night owls", "night-owls"),
        approving.asked_mail(to, "Sam", "Sunday bakers"),
        approving.open_mail(to, "there", "Sunday bakers", "sunday-bakers"),
        approving.no_mail(to, "there", "Sunday bakers", "same", "Have a look at Learning to cook."),
        reach_out_mail(to, "there"),
        danger_mail(to),
        problems_mail(to, "Africa/Kampala", [broken], new=True),
    ]
    failed = 0
    for mail in mails:
        try:
            await get_mailer().send(Mail(mail.to, f"[test] {mail.subject}", mail.body, mail.html))
            print(f"  sent    {mail.subject}")
        except Exception as e:  # report every failure, then carry on with the rest
            failed += 1
            print(f"  FAILED  {mail.subject}: {type(e).__name__}: {e}")
    print("email-test: all sent" if not failed else f"email-test: {failed} of {len(mails)} failed")
    return 1 if failed else 0


def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    parser.add_argument(
        "command",
        choices=[
            "seed",
            "porch",
            "demo",
            "sweep",
            "worker",
            "backup",
            "staff",
            "two-step-off",
            "email-test",
            "push-key",
        ],
    )
    parser.add_argument(
        "email", nargs="?", help="staff: the account's email; email-test: where to send"
    )
    parser.add_argument("--remove", action="store_true", help="staff: take team access away")
    parser.add_argument(
        "--with", dest="with_handle", help="demo: also give this account friends and a letter"
    )
    parser.add_argument("--force", action="store_true", help="demo: allow it outside development")
    args = parser.parse_args()
    if args.command == "push-key":
        from app.modules.push.webpush import new_private_key

        print(f"VAPID_PRIVATE_KEY={new_private_key()}")
    elif args.command == "seed":
        asyncio.run(_seed())
    elif args.command == "porch":
        asyncio.run(_porch())
    elif args.command == "demo":
        if get_settings().app_env == "production" and not args.force:
            parser.error(
                "demo people are for trying things locally; refusing in production (use --force if you mean it)"
            )
        asyncio.run(_demo(args.with_handle))
    elif (
        args.command == "backup"
    ):  # one now, whatever the day (the worker makes one daily by itself)
        from app import backup

        print(f"backup: {backup.run(force=True)}")
    elif args.command == "staff":
        if not args.email:
            parser.error("staff needs the account's email: python -m app.cli staff you@example.com")
        asyncio.run(_staff(args.email, args.remove))
    elif args.command == "two-step-off":
        if not args.email:
            parser.error("two-step-off needs the account's email")
        asyncio.run(_two_step_off(args.email))
    elif args.command == "email-test":
        if not args.email:
            parser.error(
                "email-test needs an address: python -m app.cli email-test you@example.com"
            )
        raise SystemExit(asyncio.run(_email_test(args.email)))
    elif args.command == "sweep":  # one round, e.g. from cron
        asyncio.run(_sweep())
    else:  # the worker container: housekeeping every few minutes until stopped
        import logging

        from app.maintenance import run_forever

        logging.basicConfig(
            level=get_settings().log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s"
        )
        asyncio.run(run_forever())


if __name__ == "__main__":
    main()
