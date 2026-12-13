import uuid

import uuid_utils


def uuid7() -> uuid.UUID:
    """Time-ordered UUID (v7), generated in the app. Returned as a standard library UUID."""
    return uuid.UUID(int=uuid_utils.uuid7().int)
