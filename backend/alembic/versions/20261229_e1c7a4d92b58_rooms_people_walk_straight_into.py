"""a host can let people come straight in, without knocking

Revision ID: e1c7a4d92b58
Revises: d8b3f0a65c17
Create Date: 2026-12-29 08:20:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e1c7a4d92b58'
down_revision: Union[str, Sequence[str], None] = 'd8b3f0a65c17'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('rooms', sa.Column('knock', sa.Boolean(), server_default='true', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('rooms', 'knock')
