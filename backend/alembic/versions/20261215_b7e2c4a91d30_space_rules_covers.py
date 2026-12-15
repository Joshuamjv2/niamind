"""editable spaces: house rules, cover photos, longer about

Revision ID: b7e2c4a91d30
Revises: 9c3d71a2e5f0
Create Date: 2026-12-15 10:20:00

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b7e2c4a91d30"
down_revision: Union[str, Sequence[str], None] = "9c3d71a2e5f0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "spaces",
        sa.Column(
            "rules", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False
        ),
    )
    op.drop_constraint(op.f("ck_spaces_about_length"), "spaces", type_="check")
    op.create_check_constraint(
        op.f("ck_spaces_about_length"), "spaces", "char_length(about) <= 280"
    )
    op.add_column("media", sa.Column("space_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        op.f("fk_media_space_id_spaces"),
        "media",
        "spaces",
        ["space_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_media_space", "media", ["space_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_media_space", table_name="media")
    op.drop_constraint(op.f("fk_media_space_id_spaces"), "media", type_="foreignkey")
    op.drop_column("media", "space_id")
    op.drop_constraint(op.f("ck_spaces_about_length"), "spaces", type_="check")
    op.create_check_constraint(
        op.f("ck_spaces_about_length"), "spaces", "char_length(about) <= 140"
    )
    op.drop_column("spaces", "rules")
