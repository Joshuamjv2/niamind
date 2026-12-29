"""a room can say more about itself: up to 500 letters

Revision ID: b7e2f4a90d13
Revises: a3d9e5c71b46
Create Date: 2026-12-29 05:50:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = 'b7e2f4a90d13'
down_revision: Union[str, Sequence[str], None] = 'a3d9e5c71b46'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_constraint(op.f('ck_rooms_topic_length'), 'rooms', type_='check')
    op.create_check_constraint(op.f('ck_rooms_topic_length'), 'rooms', 'char_length(topic) <= 500')


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("UPDATE rooms SET topic = left(topic, 140) WHERE char_length(topic) > 140")
    op.drop_constraint(op.f('ck_rooms_topic_length'), 'rooms', type_='check')
    op.create_check_constraint(op.f('ck_rooms_topic_length'), 'rooms', 'char_length(topic) <= 140')
