"""Small admin commands:  python -m app.cli seed | demo [--with HANDLE] | sweep | worker"""

import argparse
import asyncio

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
        f"seed: {added} spaces added or filled in; porch {'opened' if porch else 'already there'}"
    )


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


async def _sweep() -> None:
    from app.maintenance import run_once

    print(await run_once())
    await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    parser.add_argument("command", choices=["seed", "demo", "sweep", "worker"])
    parser.add_argument(
        "--with", dest="with_handle", help="demo: also give this account friends and a letter"
    )
    parser.add_argument("--force", action="store_true", help="demo: allow it outside development")
    args = parser.parse_args()
    if args.command == "seed":
        asyncio.run(_seed())
    elif args.command == "demo":
        if get_settings().app_env == "production" and not args.force:
            parser.error(
                "demo people are for trying things locally; refusing in production (use --force if you mean it)"
            )
        asyncio.run(_demo(args.with_handle))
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
