"""rooms: the host can choose to approve added time

Revision ID: 9b3e5c71d2a4
Revises: 4d1f299487ff
Create Date: 2026-12-19 18:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9b3e5c71d2a4'
down_revision: Union[str, Sequence[str], None] = '4d1f299487ff'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'rooms',
        sa.Column('host_approves_time', sa.Boolean(), server_default='false', nullable=False),
    )
    op.add_column('rooms', sa.Column('time_asked_minutes', sa.Integer(), nullable=True))
    op.add_column(
        'rooms',
        sa.Column(
            'time_asked_by',
            sa.UUID(),
            sa.ForeignKey('users.id', name='rooms_time_asked_by_fkey', ondelete='SET NULL'),
            nullable=True,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('rooms', 'time_asked_by')
    op.drop_column('rooms', 'time_asked_minutes')
    op.drop_column('rooms', 'host_approves_time')
