"""space members remember if they came through the space's public page

Revision ID: 8d2f4b6a1c93
Revises: 3c1e9a7d5b20
Create Date: 2026-12-16 20:45:00.000000

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "8d2f4b6a1c93"
down_revision: Union[str, Sequence[str], None] = "3c1e9a7d5b20"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("space_members", sa.Column("joined_via", sa.Text(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("space_members", "joined_via")
