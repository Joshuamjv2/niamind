"""a space's picture in lists, apart from its cover

Revision ID: f2d9b6c03e71
Revises: e1c7a4d92b58
Create Date: 2026-12-29 09:40:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f2d9b6c03e71'
down_revision: Union[str, Sequence[str], None] = 'e1c7a4d92b58'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    for name in ('space_cover', 'space_picture'):
        op.add_column('media', sa.Column(name, sa.Boolean(), server_default=sa.text('false'), nullable=False))
    # until now one photo was both
    op.execute(
        'update media set space_cover = true, space_picture = true '
        'where space_id is not null and not space_gallery'
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('media', 'space_picture')
    op.drop_column('media', 'space_cover')
