.PHONY: help install run worker sweep test lint fmt typecheck check migrate revision downgrade seed up down logs dev

help:           ## list commands
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

install:        ## create .venv and install everything
	python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt && pip install -e . --no-deps

run:            ## run the API locally with reload (needs Postgres + Redis, see .env)
	uvicorn app.main:app --reload

worker:         ## housekeeping loop (old sessions/codes, abandoned photo uploads)
	python -m app.cli worker

sweep:          ## one housekeeping round, then exit
	python -m app.cli sweep

test:           ## run the tests (needs Postgres; TEST_DATABASE_URL, default niamind_test on localhost)
	pytest

lint:           ## ruff lint + format check
	ruff check . && ruff format --check .

fmt:            ## fix lint issues and format
	ruff check --fix . && ruff format .

typecheck:      ## mypy (strict)
	mypy app tests

check: lint typecheck test   ## everything CI runs

migrate:        ## apply migrations
	alembic upgrade head

revision:       ## new migration from model changes:  make revision m="add room_bans"
	alembic revision --autogenerate -m "$(m)"

downgrade:      ## undo the newest migration
	alembic downgrade -1

seed:           ## insert seed data (safe to repeat)
	python -m app.cli seed

dev:            ## whole stack with a local database and reload
	docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

up:             ## production-shaped stack (database on the VPS)
	docker compose up -d --build

down:           ## stop the stack
	docker compose down

logs:           ## follow API logs
	docker compose logs -f api
