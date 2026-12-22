"""Posts, private hearts and comments. One visibility rule: yours, or not private and in an open space you are in.

Hearts are private: a person sees only their own heart on others' posts, and the author alone sees the count and who.
Every heart keeps who and when, which is what a later recommendation ranking (across and within spaces) will read;
`feed()` is the one place that ordering would change.

The work is split by topic into the modules next to this one (reading, writing, comments, mine, sharing,
with common for what they share). The rest of the app imports from here.
"""

from app.modules.posts.comments import add_comment, comments, remove_comment, set_comment_heart
from app.modules.posts.common import FEED_LIMIT, PINS_MAX, _visible_post
from app.modules.posts.mine import mark_seen, my_posts
from app.modules.posts.reading import feed, get, kept, search, set_heart, set_keep
from app.modules.posts.sending import (
    mark_opened,
    open_sent,
    send,
    sent_by_me,
    sent_to,
    sweep_sends,
    waiting,
)
from app.modules.posts.sharing import public_post, share, stop_sharing
from app.modules.posts.writing import create, remove, remove_for_team, update

__all__ = [
    "FEED_LIMIT",
    "PINS_MAX",
    "_visible_post",
    "add_comment",
    "comments",
    "create",
    "feed",
    "get",
    "kept",
    "mark_opened",
    "mark_seen",
    "my_posts",
    "open_sent",
    "public_post",
    "remove",
    "remove_comment",
    "remove_for_team",
    "search",
    "send",
    "sent_by_me",
    "sent_to",
    "set_comment_heart",
    "set_heart",
    "set_keep",
    "share",
    "stop_sharing",
    "sweep_sends",
    "update",
    "waiting",
]
