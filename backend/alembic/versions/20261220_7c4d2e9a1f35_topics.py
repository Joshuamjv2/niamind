"""topics: one list the team keeps; what spaces are about (public) and what people are interested in (private)

Revision ID: 7c4d2e9a1f35
Revises: 6e2a8c4f1b07
Create Date: 2026-12-20 20:00:00.000000

"""
import uuid
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7c4d2e9a1f35'
down_revision: Union[str, Sequence[str], None] = '6e2a8c4f1b07'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# the starter list (same as app/modules/topics/seed.py, kept here so this migration never changes)
TOPICS = [
    ('reading', 'Reading & books'), ('drawing', 'Drawing & art'), ('walking', 'Walks & the city'),
    ('making', 'Making things'), ('writing', 'Writing'), ('music', 'Music'), ('cooking', 'Cooking & food'),
    ('nature', 'Nature & gardening'), ('moving', 'Moving & fitness'), ('animals', 'Animals'), ('faith', 'Faith'),
    ('parenting', 'Parenting'), ('studying', 'Studying'), ('work', 'Work & money'), ('new-place', 'New in town'),
    ('sleep', 'Late nights & sleep'), ('worry', 'Worry & overthinking'), ('low', 'Feeling low'),
    ('alone', 'Feeling alone'), ('missing', 'Missing someone'), ('slowing', 'Slowing down'), ('recovery', 'Recovery'),
]
STARTER = {
    'night-owls': ['sleep', 'alone'], 'starting-something': ['work', 'making'], 'missing-someone': ['missing'],
    'work-life': ['work'], 'slow-walks': ['walking', 'slowing'], 'small-gardens': ['nature'],
    'making-things': ['making', 'drawing'], 'new-city': ['new-place', 'walking'], 'money-talk': ['work'],
    'faith-and-doubt': ['faith'], 'slow-mornings': ['slowing', 'sleep'], 'learning-to-cook': ['cooking'],
    'rest-days': ['slowing'], 'far-from-home': ['new-place', 'missing'], 'tired-parents': ['parenting'],
    'animals': ['animals'],
}


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'topics',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('slug', sa.Text(), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('position', sa.Integer(), server_default='0', nullable=False),
        sa.Column('hidden', sa.Boolean(), server_default='false', nullable=False),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_topics')),
    )
    op.create_index('uq_topics_slug', 'topics', ['slug'], unique=True)
    op.create_table(
        'space_topics',
        sa.Column('space_id', sa.UUID(), nullable=False),
        sa.Column('topic_id', sa.UUID(), nullable=False),
        sa.ForeignKeyConstraint(['space_id'], ['spaces.id'], name=op.f('fk_space_topics_space_id_spaces'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['topic_id'], ['topics.id'], name=op.f('fk_space_topics_topic_id_topics'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('space_id', 'topic_id', name=op.f('pk_space_topics')),
    )
    op.create_index('ix_space_topics_topic', 'space_topics', ['topic_id'])
    op.create_table(
        'user_interests',
        sa.Column('user_id', sa.UUID(), nullable=False),
        sa.Column('topic_id', sa.UUID(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_user_interests_user_id_users'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['topic_id'], ['topics.id'], name=op.f('fk_user_interests_topic_id_topics'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'topic_id', name=op.f('pk_user_interests')),
    )

    topics = sa.table('topics', sa.column('id', sa.UUID()), sa.column('slug', sa.Text()), sa.column('name', sa.Text()), sa.column('position', sa.Integer()))
    rows = [{'id': uuid.uuid4(), 'slug': s, 'name': n, 'position': i} for i, (s, n) in enumerate(TOPICS)]
    op.bulk_insert(topics, rows)
    ids = {r['slug']: r['id'] for r in rows}
    # the starter spaces that already exist on this server get what they're about
    conn = op.get_bind()
    for slug, wanted in STARTER.items():
        space_id = conn.execute(sa.text('SELECT id FROM spaces WHERE slug = :s'), {'s': slug}).scalar()
        if space_id is None:
            continue
        for t in wanted:
            conn.execute(
                sa.text('INSERT INTO space_topics (space_id, topic_id) VALUES (:s, :t) ON CONFLICT DO NOTHING'),
                {'s': space_id, 't': ids[t]},
            )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('user_interests')
    op.drop_index('ix_space_topics_topic', table_name='space_topics')
    op.drop_table('space_topics')
    op.drop_index('uq_topics_slug', table_name='topics')
    op.drop_table('topics')
