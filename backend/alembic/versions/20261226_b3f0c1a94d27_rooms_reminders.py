"""rooms: which reminders have gone

Revision ID: b3f0c1a94d27
Revises: 7186b9d3e798
Create Date: 2026-12-26 00:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b3f0c1a94d27'
down_revision: Union[str, Sequence[str], None] = '7186b9d3e798'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('rooms', sa.Column('reminded', sa.SmallInteger(), server_default='0', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('rooms', 'reminded')
