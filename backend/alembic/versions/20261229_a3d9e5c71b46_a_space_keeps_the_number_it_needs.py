"""a space keeps the number of people it was approved with

Revision ID: a3d9e5c71b46
Revises: f1b6d4a83c02
Create Date: 2026-12-29 04:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a3d9e5c71b46'
down_revision: Union[str, Sequence[str], None] = 'f1b6d4a83c02'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('spaces', sa.Column('opens_with', sa.SmallInteger(), nullable=True))
    # the ones waiting now keep today's number (8 at most, as the team can set it from here on)
    op.execute(
        "UPDATE spaces SET opens_with = LEAST(8, COALESCE("
        "(SELECT value FROM app_limits WHERE key = 'space_people'), 3)) WHERE gathering"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('spaces', 'opens_with')
