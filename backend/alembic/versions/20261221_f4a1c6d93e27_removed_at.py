"""posts and comments: removed_at, so the team can put back what was taken down (for 30 days)

Revision ID: f4a1c6d93e27
Revises: e3f0b5c82d16
Create Date: 2026-12-21 17:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f4a1c6d93e27'
down_revision: Union[str, Sequence[str], None] = 'e3f0b5c82d16'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('posts', sa.Column('removed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('comments', sa.Column('removed_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('comments', 'removed_at')
    op.drop_column('posts', 'removed_at')
