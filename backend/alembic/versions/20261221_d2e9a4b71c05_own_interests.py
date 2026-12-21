"""topics: two groups, and interests and space topics people write themselves (for the team to sort)

Revision ID: d2e9a4b71c05
Revises: c1d8f3a26e74
Create Date: 2026-12-21 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd2e9a4b71c05'
down_revision: Union[str, Sequence[str], None] = 'c1d8f3a26e74'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

LIFE = ('parenting', 'studying', 'work', 'new-place', 'sleep', 'worry', 'low', 'alone', 'missing', 'slowing', 'recovery')


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('topics', sa.Column('kind', sa.Text(), server_default='enjoy', nullable=False))
    op.execute(sa.text("update topics set kind = 'life' where slug = any(:s)").bindparams(s=list(LIFE)))
    op.create_table('topic_suggestions',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('space_id', sa.UUID(), nullable=True),
    sa.Column('words', sa.Text(), nullable=False),
    sa.Column('norm', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('char_length(words) between 2 and 40', name=op.f('ck_topic_suggestions_words_length')),
    sa.ForeignKeyConstraint(['space_id'], ['spaces.id'], name=op.f('fk_topic_suggestions_space_id_spaces'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_topic_suggestions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_topic_suggestions'))
    )
    op.create_index('ix_topic_suggestions_norm', 'topic_suggestions', ['norm'], unique=False)
    op.create_index('ix_topic_suggestions_user', 'topic_suggestions', ['user_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_topic_suggestions_user', table_name='topic_suggestions')
    op.drop_index('ix_topic_suggestions_norm', table_name='topic_suggestions')
    op.drop_table('topic_suggestions')
    op.drop_column('topics', 'kind')
