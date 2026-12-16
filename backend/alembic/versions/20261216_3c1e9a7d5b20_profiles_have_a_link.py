"""profiles have one link

Revision ID: 3c1e9a7d5b20
Revises: f82503f29fd6
Create Date: 2026-12-16 18:30:00.000000

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "3c1e9a7d5b20"
down_revision: Union[str, Sequence[str], None] = "f82503f29fd6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("profiles", sa.Column("link", sa.Text(), server_default="", nullable=False))
    op.create_check_constraint(op.f("ck_profiles_link_len"), "profiles", "char_length(link) <= 200")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_profiles_link_len"), "profiles", type_="check")
    op.drop_column("profiles", "link")
