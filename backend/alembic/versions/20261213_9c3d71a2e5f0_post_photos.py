"""photos in posts: each photo points at its post

Revision ID: 9c3d71a2e5f0
Revises: 4ffa816e35b7
Create Date: 2026-12-13 15:40:00

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "9c3d71a2e5f0"
down_revision: Union[str, Sequence[str], None] = "4ffa816e35b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("media", sa.Column("post_id", sa.UUID(), nullable=True))
    op.add_column("media", sa.Column("position", sa.Integer(), server_default="0", nullable=False))
    op.create_foreign_key(
        op.f("fk_media_post_id_posts"), "media", "posts", ["post_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_media_post", "media", ["post_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_media_post", table_name="media")
    op.drop_constraint(op.f("fk_media_post_id_posts"), "media", type_="foreignkey")
    op.drop_column("media", "position")
    op.drop_column("media", "post_id")
