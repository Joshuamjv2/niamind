"""oauth identities, password optional

Revision ID: f45ae329d49a
Revises: fcc71293e10c
Create Date: 2026-12-07 13:58:19.051956

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f45ae329d49a'
down_revision: Union[str, Sequence[str], None] = 'fcc71293e10c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('oauth_identities',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('provider', sa.Text(), nullable=False),
    sa.Column('subject', sa.Text(), nullable=False),
    sa.Column('email', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('last_login_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("provider in ('google', 'apple')", name=op.f('ck_oauth_identities_provider')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_oauth_identities_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_oauth_identities'))
    )
    op.create_index('uq_oauth_identities_provider_subject', 'oauth_identities', ['provider', 'subject'], unique=True)
    op.create_index('uq_oauth_identities_user_provider', 'oauth_identities', ['user_id', 'provider'], unique=True)
    op.alter_column('users', 'password_hash',
               existing_type=sa.TEXT(),
               nullable=True)


def downgrade() -> None:
    """Downgrade schema. Fails if anyone signed up with Google/Apple only (no password): that is intended."""
    op.alter_column('users', 'password_hash',
               existing_type=sa.TEXT(),
               nullable=False)
    op.drop_index('uq_oauth_identities_user_provider', table_name='oauth_identities')
    op.drop_index('uq_oauth_identities_provider_subject', table_name='oauth_identities')
    op.drop_table('oauth_identities')
