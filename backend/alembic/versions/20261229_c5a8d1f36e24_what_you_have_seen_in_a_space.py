"""when you last looked at a space, so its dot stays off once you have

Revision ID: c5a8d1f36e24
Revises: b7e2f4a90d13
Create Date: 2026-12-29 06:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c5a8d1f36e24'
down_revision: Union[str, Sequence[str], None] = 'b7e2f4a90d13'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('space_members', sa.Column('seen_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('space_members', 'seen_at')
