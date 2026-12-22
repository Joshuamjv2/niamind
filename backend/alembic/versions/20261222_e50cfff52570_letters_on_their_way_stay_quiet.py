"""letters on their way stay quiet

Revision ID: e50cfff52570
Revises: a1efcb0cea7d
Create Date: 2026-12-22 22:45:28.441410

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'e50cfff52570'
down_revision: Union[str, Sequence[str], None] = 'a1efcb0cea7d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Letters sent before this one: their line under the bell waits until they land too."""
    op.execute(
        "update updates set created_at = (data->>'arrives')::timestamptz "
        "where kind = 'letter' and (data->>'arrives')::timestamptz > now()"
    )


def downgrade() -> None:
    """Nothing to undo."""
