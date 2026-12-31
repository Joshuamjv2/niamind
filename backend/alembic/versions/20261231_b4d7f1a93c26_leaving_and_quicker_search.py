"""who is deleting their account, and search inside lists

Revision ID: b4d7f1a93c26
Revises: a7e4c1d85f30
Create Date: 2026-12-31 11:40:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = 'b4d7f1a93c26'
down_revision: Union[str, Sequence[str], None] = 'a7e4c1d85f30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("CREATE INDEX ix_users_leaving ON users (id) WHERE status = 'pending_deletion'")
    op.execute(
        "CREATE INDEX posts_list_trgm ON posts USING gin ((list::text) gin_trgm_ops) WHERE list IS NOT NULL"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP INDEX posts_list_trgm")
    op.execute("DROP INDEX ix_users_leaving")
