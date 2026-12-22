"""the porch's own account: an address on our domain, so nobody else can ever get its password reset

Revision ID: e2a7c35d8b64
Revises: d1f6b24c7a53
Create Date: 2026-12-22 18:50:00

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'e2a7c35d8b64'
down_revision: Union[str, Sequence[str], None] = 'd1f6b24c7a53'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Only the account the seed made, and only while nobody can sign in to it."""
    op.execute(
        "update users set email = 'team@niamind.com' "
        "where handle = 'niamind' and email = 'team@niamind.app' and password_hash is null "
        "and not exists (select 1 from users where email = 'team@niamind.com')"
    )


def downgrade() -> None:
    """Nothing to undo: the old address was a mistake."""
