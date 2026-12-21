"""posts: share outside Niamind, turn comments off

Revision ID: 8e1b5d3c7a92
Revises: 7c4d2e9a1f35
Create Date: 2026-12-21 03:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '8e1b5d3c7a92'
down_revision: Union[str, Sequence[str], None] = '7c4d2e9a1f35'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    for name, default in (
        ('comments_off', 'false'),
        ('share_open', 'true'),
        ('author_shared', 'false'),
        ('share_named', 'false'),
    ):
        op.add_column(
            'posts', sa.Column(name, sa.Boolean(), server_default=default, nullable=False)
        )
    op.add_column(
        'profiles',
        sa.Column('posts_shareable', sa.Boolean(), server_default='true', nullable=False),
    )
    op.create_table('post_shares',
    sa.Column('post_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['post_id'], ['posts.id'], name=op.f('fk_post_shares_post_id_posts'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_post_shares_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('post_id', 'user_id', name=op.f('pk_post_shares'))
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('post_shares')
    op.drop_column('profiles', 'posts_shareable')
    for name in ('share_named', 'author_shared', 'share_open', 'comments_off'):
        op.drop_column('posts', name)
