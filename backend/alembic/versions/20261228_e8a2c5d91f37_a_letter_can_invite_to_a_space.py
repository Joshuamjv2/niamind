"""a letter from a link can also invite to a space

Revision ID: e8a2c5d91f37
Revises: d5e1b7c40a68
Create Date: 2026-12-28 14:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e8a2c5d91f37'
down_revision: Union[str, Sequence[str], None] = 'd5e1b7c40a68'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('letter_links', sa.Column('space_id', sa.UUID(), nullable=True))
    op.create_foreign_key(op.f('fk_letter_links_space_id_spaces'), 'letter_links', 'spaces', ['space_id'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f('fk_letter_links_space_id_spaces'), 'letter_links', type_='foreignkey')
    op.drop_column('letter_links', 'space_id')
