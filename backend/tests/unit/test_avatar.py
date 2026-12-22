import importlib.util
import uuid
from pathlib import Path
from types import ModuleType

import pytest

from app.modules.accounts.avatar import AVATAR_KEYS, check, plain, resolve


def test_resolve_keeps_choices_and_drops_anything_else() -> None:
    uid = uuid.uuid4()
    face = resolve(
        uid, {"hair": "locs_up", "bg": "#FFF1C7", "evil": "x", "top": "red", "shirt": "#000000"}
    )
    assert (face.hair, face.bg) == ("locs_up", "#FFF1C7")
    assert face.top == plain(uid)["top"]  # "red" is not a colour we store
    assert set(face.model_dump()) == AVATAR_KEYS | {"ours"}


def test_plain_face_is_the_same_every_time() -> None:
    uid = uuid.uuid4()
    assert plain(uid) == plain(uid)
    assert set(plain(uid)) == AVATAR_KEYS
    assert check(plain(uid)) == plain(uid)  # a plain face is itself a valid face


def test_check_refuses_unknowns() -> None:
    with pytest.raises(ValueError):
        check({"hair": "mohawk"})
    with pytest.raises(ValueError):
        check({"style": "short"})


def _migration() -> ModuleType:
    path = next(Path("alembic/versions").glob("*_c41f8e2d6a07_avatar_faces.py"))
    spec = importlib.util.spec_from_file_location("avatar_faces", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_old_avatars_become_the_nearest_new_face() -> None:
    m = _migration()
    old = {
        "bg": "#cbeae4",
        "skin": "#8D5524",
        "hair": "#1B1B1B",
        "shirt": "#1F8A7D",
        "style": "curly",
        "look": "x",
    }
    assert m._is_old(old)
    new = m._convert(old)
    assert new == {
        "bg": "#CBEAE4",
        "skin": "#8D5524",
        "hair_colour": "#1B1B1B",
        "top": "#1F8A7D",
        "hair": "curly",
    }
    assert check(new) == new
    assert m._convert({"style": 2})["hair"] == "bun"
    assert not m._is_old({"hair": "locs", "hair_colour": "#1B1B1B"})
