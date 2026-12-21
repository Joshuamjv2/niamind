"""pins on posts and album, reports know their space (for its keepers)

Revision ID: c1d8f3a26e74
Revises: a4c7e2f19b58
Create Date: 2026-12-21 11:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c1d8f3a26e74'
down_revision: Union[str, Sequence[str], None] = 'a4c7e2f19b58'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    for table in ('posts', 'album_photos', 'album_collections'):
        op.add_column(table, sa.Column('pinned_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('reports', sa.Column('space_id', sa.UUID(), nullable=True))
    op.create_foreign_key(op.f('fk_reports_space_id_spaces'), 'reports', 'spaces', ['space_id'], ['id'], ondelete='SET NULL')
    op.create_index('ix_reports_space', 'reports', ['space_id', 'status'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_reports_space', table_name='reports')
    op.drop_constraint(op.f('fk_reports_space_id_spaces'), 'reports', type_='foreignkey')
    op.drop_column('reports', 'space_id')
    for table in ('album_collections', 'album_photos', 'posts'):
        op.drop_column(table, 'pinned_at')
