"""Import every model module so Alembic sees one Base.metadata. Add new modules here."""

from app.db import Base
from app.modules.accounts import models as accounts_models
from app.modules.album import models as album_models
from app.modules.circle import models as circle_models
from app.modules.emojis import models as emojis_models
from app.modules.journal import models as journal_models
from app.modules.limits import models as limits_models
from app.modules.media import models as media_models
from app.modules.posts import models as posts_models
from app.modules.problems import models as problems_models
from app.modules.push import models as push_models
from app.modules.rooms import models as rooms_models
from app.modules.safety import models as safety_models
from app.modules.spaces import models as spaces_models
from app.modules.teamlog import models as teamlog_models
from app.modules.topics import models as topics_models
from app.modules.updates import models as updates_models
from app.modules.voice import models as voice_models

__all__ = [
    "Base",
    "accounts_models",
    "album_models",
    "circle_models",
    "emojis_models",
    "journal_models",
    "limits_models",
    "media_models",
    "posts_models",
    "problems_models",
    "push_models",
    "rooms_models",
    "safety_models",
    "spaces_models",
    "teamlog_models",
    "topics_models",
    "updates_models",
    "voice_models",
]
