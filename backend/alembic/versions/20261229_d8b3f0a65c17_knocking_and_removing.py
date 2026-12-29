"""knocking on a room's door, and people a host removed from it

Revision ID: d8b3f0a65c17
Revises: c5a8d1f36e24
Create Date: 2026-12-29 08:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd8b3f0a65c17'
down_revision: Union[str, Sequence[str], None] = 'c5a8d1f36e24'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _who() -> list[sa.Column]:
    return [
        sa.Column('room_id', sa.Uuid(), sa.ForeignKey('rooms.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
    ]


def upgrade() -> None:
    """Upgrade schema."""
    now = sa.text('now()')
    # whoever already had a way in keeps it
    op.add_column('room_passes', sa.Column('ok', sa.Boolean(), server_default='true', nullable=False))
    op.alter_column('room_passes', 'ok', server_default='false')
    op.create_table(
        'room_knocks',
        *_who(),
        sa.Column('at', sa.DateTime(timezone=True), server_default=now, nullable=False),
        sa.Column('seen_at', sa.DateTime(timezone=True), server_default=now, nullable=False),
        sa.Column('no_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        'room_removed',
        *_who(),
        sa.Column('at', sa.DateTime(timezone=True), server_default=now, nullable=False),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('room_removed')
    op.drop_table('room_knocks')
    op.drop_column('room_passes', 'ok')
