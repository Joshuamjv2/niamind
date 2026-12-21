"""space_removals: people a space's keepers took out of it, and their ask to the team

Revision ID: e3f0b5c82d16
Revises: d2e9a4b71c05
Create Date: 2026-12-21 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e3f0b5c82d16'
down_revision: Union[str, Sequence[str], None] = 'd2e9a4b71c05'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('space_removals',
    sa.Column('space_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('by_id', sa.UUID(), nullable=True),
    sa.Column('note', sa.Text(), server_default='', nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('appeal', sa.Text(), nullable=True),
    sa.Column('appealed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('upheld_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint('char_length(note) <= 300', name=op.f('ck_space_removals_note_length')),
    sa.CheckConstraint('char_length(appeal) <= 500', name=op.f('ck_space_removals_appeal_length')),
    sa.ForeignKeyConstraint(['by_id'], ['users.id'], name=op.f('fk_space_removals_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['space_id'], ['spaces.id'], name=op.f('fk_space_removals_space_id_spaces'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_space_removals_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('space_id', 'user_id', name=op.f('pk_space_removals'))
    )
    op.create_index('ix_space_removals_appealed', 'space_removals', ['appealed_at'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_space_removals_appealed', table_name='space_removals')
    op.drop_table('space_removals')
