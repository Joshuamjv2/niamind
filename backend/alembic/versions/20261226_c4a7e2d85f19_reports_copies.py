"""reports: copies of what was reported, "seems under 18", and a report outlives whoever sent it

Revision ID: c4a7e2d85f19
Revises: b3f0c1a94d27
Create Date: 2026-12-26 06:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'c4a7e2d85f19'
down_revision: Union[str, Sequence[str], None] = 'b3f0c1a94d27'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REASON = 'ck_reports_reason_known'
SENDER = 'fk_reports_reporter_id_users'


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('reports', sa.Column('copies', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.drop_constraint(op.f(REASON), 'reports', type_='check')
    op.create_check_constraint(
        op.f(REASON), 'reports', "reason in ('unkind', 'sexual', 'spam', 'danger', 'underage', 'other')"
    )
    op.alter_column('reports', 'reporter_id', existing_type=sa.UUID(), nullable=True)
    op.drop_constraint(op.f(SENDER), 'reports', type_='foreignkey')
    op.create_foreign_key(op.f(SENDER), 'reports', 'users', ['reporter_id'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("delete from reports where reporter_id is null")
    op.drop_constraint(op.f(SENDER), 'reports', type_='foreignkey')
    op.create_foreign_key(op.f(SENDER), 'reports', 'users', ['reporter_id'], ['id'], ondelete='CASCADE')
    op.alter_column('reports', 'reporter_id', existing_type=sa.UUID(), nullable=False)
    op.execute("update reports set reason = 'other' where reason = 'underage'")
    op.drop_constraint(op.f(REASON), 'reports', type_='check')
    op.create_check_constraint(
        op.f(REASON), 'reports', "reason in ('unkind', 'sexual', 'spam', 'danger', 'other')"
    )
    op.drop_column('reports', 'copies')
