"""letters from a link, and spaces that open once enough people are in

Revision ID: d5e1b7c40a68
Revises: c4a7e2d85f19
Create Date: 2026-12-28 14:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd5e1b7c40a68'
down_revision: Union[str, Sequence[str], None] = 'c4a7e2d85f19'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    now = sa.text('now()')
    op.add_column('spaces', sa.Column('gathering', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column('letters', sa.Column('held', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column('friend_requests', sa.Column('by_letter', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.create_table(
        'letter_links',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('code', sa.Text(), nullable=False),
        sa.Column('from_id', sa.UUID(), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('paper', sa.Text(), nullable=False),
        sa.Column('style', sa.Text(), nullable=False),
        sa.Column('signature', sa.Text(), server_default='', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=now, nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('opened_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('emailed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('taken_by', sa.UUID(), nullable=True),
        sa.Column('taken_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('char_length(body) <= 1500', name=op.f('ck_letter_links_body_length')),
        sa.CheckConstraint('char_length(signature) <= 20000', name=op.f('ck_letter_links_signature_length')),
        sa.CheckConstraint("paper in ('cream', 'sky', 'blush', 'sage')", name=op.f('ck_letter_links_paper_known')),
        sa.CheckConstraint("style in ('hand', 'lined', 'plain')", name=op.f('ck_letter_links_style_known')),
        sa.ForeignKeyConstraint(['from_id'], ['users.id'], name=op.f('fk_letter_links_from_id_users'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['taken_by'], ['users.id'], name=op.f('fk_letter_links_taken_by_users'), ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_letter_links')),
        sa.UniqueConstraint('code', name=op.f('uq_letter_links_code')),
    )
    op.create_index('ix_letter_links_from_created', 'letter_links', ['from_id', 'created_at'])
    op.create_table(
        'no_letters',
        sa.Column('mark', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=now, nullable=False),
        sa.PrimaryKeyConstraint('mark', name=op.f('pk_no_letters')),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('no_letters')
    op.drop_index('ix_letter_links_from_created', table_name='letter_links')
    op.drop_table('letter_links')
    op.drop_column('spaces', 'gathering')
    op.drop_column('friend_requests', 'by_letter')
    op.execute('delete from letters where held')
    op.drop_column('letters', 'held')
