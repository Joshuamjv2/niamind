"""search forgives spelling: trigram matching and indexes

Revision ID: 6e2a8c4f1b07
Revises: 9b3e5c71d2a4
Create Date: 2026-12-20 19:00:00.000000

"""

from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = "6e2a8c4f1b07"
down_revision: Union[str, Sequence[str], None] = "9b3e5c71d2a4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (index, table, column): what the search box looks through
INDEXES = [
    ("spaces_title_trgm", "spaces", "title"),
    ("spaces_about_trgm", "spaces", "about"),
    ("users_display_name_trgm", "users", "display_name"),
    ("users_handle_trgm", "users", "handle"),
    ("posts_text_trgm", "posts", "text"),
]


def upgrade() -> None:
    """Upgrade schema."""
    # pg_trgm ships with Postgres and is a trusted extension: the database's owner can turn it on
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for name, table, column in INDEXES:
        op.execute(
            f"CREATE INDEX IF NOT EXISTS {name} ON {table} USING gin ({column} gin_trgm_ops)"
        )


def downgrade() -> None:
    """Downgrade schema."""
    for name, _, _ in INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
