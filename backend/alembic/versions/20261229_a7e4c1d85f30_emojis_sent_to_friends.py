"""emojis sent to friends

Revision ID: a7e4c1d85f30
Revises: f2d9b6c03e71
Create Date: 2026-12-29 11:40:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a7e4c1d85f30'
down_revision: Union[str, Sequence[str], None] = 'f2d9b6c03e71'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'emoji_sends',
        sa.Column('emoji_id', sa.Uuid(), sa.ForeignKey('emojis.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('from_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('to_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    )
    op.create_index('ix_emoji_sends_from', 'emoji_sends', ['from_id'])
    op.create_index('ix_emoji_sends_to', 'emoji_sends', ['to_id'])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('emoji_sends')
