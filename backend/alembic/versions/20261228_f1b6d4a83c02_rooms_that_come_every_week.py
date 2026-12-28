"""rooms that come round every week

Revision ID: f1b6d4a83c02
Revises: e8a2c5d91f37
Create Date: 2026-12-28 18:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f1b6d4a83c02'
down_revision: Union[str, Sequence[str], None] = 'e8a2c5d91f37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('rooms', sa.Column('weekly_tz', sa.Text(), nullable=True))
    op.add_column('rooms', sa.Column('weekly_minutes', sa.Integer(), nullable=True))
    op.add_column('rooms', sa.Column('weekly_missed', sa.SmallInteger(), server_default='0', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('rooms', 'weekly_missed')
    op.drop_column('rooms', 'weekly_minutes')
    op.drop_column('rooms', 'weekly_tz')
