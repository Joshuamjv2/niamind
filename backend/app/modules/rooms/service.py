"""Rooms: small live conversations inside a space, plus the porch that is open to everyone.

Rules, in one place:
- You can see the porch, and rooms in open spaces you are a member of.
- A private room has a six-digit code. Whoever has it (or a link with it) comes in, from outside the space too;
  others only see that it's there. Only its hosts see the code, and can change it.
- While a host is in, people knock and a host lets them in (door.py). A host can remove someone, for good.
- You are in one room at a time. Joining another moves you.
- You come in listening (only its hosts see you). Stepping forward to speak makes you a face and lets you write.
- Chat starts from when you came in. Pins and shared notes catch you up.
- A room can be planned up to a week ahead. Its host can move it or call it off until it starts; whoever said
  they'd come is told ten minutes before, and when it opens.
- Only hosts pin, change the size, or close. Closing warns everyone, then the room and all its chat are deleted.

The work is split by topic into the modules next to this one (listing, joining, chat, hosting, timing,
sweeping, with common for what they share). The rest of the app imports from here.
"""

from app.modules.rooms.chat import (
    dismiss_pin,
    react,
    send,
    send_voice,
    set_pinned,
    share_note,
    suggest_pin,
)
from app.modules.rooms.common import ROOM_AHEAD, _let_in, _room
from app.modules.rooms.door import answer as answer_door
from app.modules.rooms.door import remove as remove_person
from app.modules.rooms.door import stop as stop_waiting
from app.modules.rooms.door import waiting
from app.modules.rooms.hosting import (
    close,
    make_private,
    new_code,
    open_room,
    set_about,
    set_cap,
    set_knock,
)
from app.modules.rooms.joining import give_code, join, leave, speak, toggle_going, toggle_line
from app.modules.rooms.leaving import out_of_all, out_of_space
from app.modules.rooms.leaving import tell as tell_left
from app.modules.rooms.listing import all_rooms, current, list_rooms, room_of, spaces_of, view
from app.modules.rooms.planning import call_off, move, remind
from app.modules.rooms.sweeping import sweep
from app.modules.rooms.timing import answer_time, more_time

__all__ = [
    "ROOM_AHEAD",
    "_let_in",
    "_room",
    "all_rooms",
    "answer_door",
    "answer_time",
    "remove_person",
    "stop_waiting",
    "waiting",
    "call_off",
    "close",
    "current",
    "make_private",
    "dismiss_pin",
    "give_code",
    "join",
    "leave",
    "list_rooms",
    "more_time",
    "move",
    "react",
    "new_code",
    "remind",
    "open_room",
    "out_of_all",
    "out_of_space",
    "room_of",
    "send",
    "set_about",
    "send_voice",
    "set_cap",
    "set_knock",
    "set_pinned",
    "share_note",
    "tell_left",
    "spaces_of",
    "speak",
    "suggest_pin",
    "sweep",
    "toggle_going",
    "toggle_line",
    "view",
]
