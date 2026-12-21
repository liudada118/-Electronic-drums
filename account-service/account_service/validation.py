"""What the service accepts. Practice data is rebuilt field by field: unknown keys are dropped, wrong types rejected."""
from __future__ import annotations

import math
import re
import unicodedata
from datetime import datetime, timedelta, timezone

from .config import PHONE

ITEM_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")
SHORT_ID = re.compile(r"[A-Za-z0-9_-]{1,40}")
CODE = re.compile(r"[0-9]{6}")
WORD = re.compile(r"[A-Za-z]{1,12}")
HASH = re.compile(r"[0-9a-f]{64}")
STAMP = re.compile(r"[0-9T:.Z+-]{10,35}")   # an ISO moment, as app.js writes them
INVITE = re.compile(r"[A-Za-z0-9]{12}")
# The drum's eight zones and, on the mat's other side, the piano's eight keys (piano.js KEYS): a strike names one of them.
DRUM_PADS = ("kick", "snare", "hat", "tomHi", "tomMid", "tomLo", "crash", "ride")
PIANO_KEYS = ("do", "re", "mi", "fa", "sol", "la", "si", "doHi")
PADS = frozenset(DRUM_PADS + PIANO_KEYS)
RATINGS = frozenset(("perfect", "good", "wrong", "extra", "miss"))
DIFFICULTIES = frozenset(("easy", "normal"))   # the page calls them 基础 and 进阶
SPEEDS = (0.75, 1.0, 1.25)
VISIBILITIES = ("private", "public", "featured")   # featured is picked by the operators, never by an owner
MEMBER_CAP_MAX = 200
PUBLIC_CAP_MIN = 2     # a circle strangers can join always has a limit
MAX_FAVORITES = 500
MAX_HISTORY = 100
MAX_NOTES = 6000
MAX_EVENTS = 2000
MAX_FAV_OPS = 500
ZERO_WIDTH_JOINER = chr(0x200D)
CHINA = timezone(timedelta(hours=8))  # license periods are written as calendar days in China


class Invalid(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def phone(value) -> str:
    text = re.sub(r"[\s-]", "", value) if isinstance(value, str) else ""
    if not PHONE.fullmatch(text):
        raise Invalid("invalid_phone", "请输入 11 位手机号")
    return text


def code(value) -> str:
    text = value.strip() if isinstance(value, str) else ""
    if not CODE.fullmatch(text):
        raise Invalid("code_invalid", "验证码是 6 位数字")
    return text


def _unprintable(text: str) -> bool:
    # Control, format, surrogate, private-use and unassigned characters.
    return any(unicodedata.category(ch).startswith("C") for ch in text)


def nickname(value) -> str:
    text = " ".join(unicodedata.normalize("NFC", value).split()) if isinstance(value, str) else ""
    # The zero-width joiner holds a family emoji together; every other invisible character is refused.
    if not 1 <= len(text) <= 20 or _unprintable(text.replace(ZERO_WIDTH_JOINER, "")):
        raise Invalid("invalid_nickname", "昵称需要 1–20 个字符")
    return text


def password(value, phone_number: str) -> str:
    if (not isinstance(value, str) or not 8 <= len(value) <= 64 or _unprintable(value) or any(ch.isspace() for ch in value)
            or not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value)):
        raise Invalid("weak_password", "密码需要 8–64 位，同时包含字母和数字，不含空格")
    if phone_number in value:
        raise Invalid("weak_password", "密码里不能包含手机号")
    return value


def text(value, name: str, limit: int, required: bool = False) -> str:
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise Invalid("invalid_request", f"{name}格式不正确")
    value = " ".join(unicodedata.normalize("NFC", value).split())
    if required and not value:
        raise Invalid("invalid_request", f"请填写{name}")
    if len(value) > limit or _unprintable(value):
        raise Invalid("invalid_request", f"{name}最多 {limit} 个字符")
    return value


def text_list(value, name: str, max_items: int, max_len: int) -> list:
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > max_items:
        raise Invalid("invalid_request", f"{name}最多 {max_items} 个")
    return list(dict.fromkeys(item for item in (text(entry, name, max_len) for entry in value) if item))


def integer(value, name: str, low: int, high: int) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise Invalid("invalid_request", f"{name}需要在 {low}–{high} 之间")
    return value


def choice(value, name: str, options: tuple) -> str:
    if value not in options:
        raise Invalid("invalid_request", f"{name}只能是 {' / '.join(options)}")
    return value


def url(value, name: str) -> str:
    value = text(value, name, 500)
    if value and not value.startswith(("https://", "http://", "/")):
        raise Invalid("invalid_request", f"{name}需要是 http(s) 地址或站内路径")
    return value


def when(value, name: str, end_of_day: bool = False) -> float | None:
    """A day (2026-12-31, taken as that day in China: its start, or its last second with end_of_day) or a full
    ISO time. Nothing given means no limit."""
    if value is None or value == "":
        return None
    text_value = value.strip() if isinstance(value, str) else ""
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text_value):
            moment = datetime.fromisoformat(text_value).replace(tzinfo=CHINA)
            if end_of_day:
                moment = moment.replace(hour=23, minute=59, second=59)
        elif 10 < len(text_value) <= 40:
            moment = datetime.fromisoformat(text_value.replace("Z", "+00:00"))
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=CHINA)
        else:
            raise ValueError(text_value)
        return moment.timestamp()
    except (ValueError, OverflowError, OSError):
        raise Invalid("invalid_request", f"{name}格式不正确，应形如 2026-12-31") from None


def _bad() -> Invalid:
    return Invalid("invalid_data", "练习数据的格式不正确")


def _number(value, low: float, high: float, bad=_bad):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise bad()
    return value


def _match(value, pattern: re.Pattern, bad=_bad) -> str:
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise bad()
    return value


def favorites(value) -> list:
    if not isinstance(value, list) or len(value) > MAX_FAVORITES:
        raise _bad()
    return list(dict.fromkeys(_match(item, ITEM_ID) for item in value))


def _history_entry(value) -> dict:
    if not isinstance(value, dict):
        raise _bad()
    title = value.get("title")
    date = value.get("date")
    if not isinstance(title, str) or not 1 <= len(title) <= 120 or _unprintable(title):
        raise _bad()
    if not isinstance(date, str) or not re.fullmatch(r"[0-9T:.Z+-]{10,35}", date):
        raise _bad()
    lesson = value.get("lesson")
    return {
        "id": _match(value.get("id"), SHORT_ID),
        "itemId": _match(value.get("itemId"), ITEM_ID),
        "title": title,
        "cover": _match(value.get("cover"), SHORT_ID),
        "lesson": None if lesson is None else _match(lesson, SHORT_ID),
        "bpm": _number(value.get("bpm"), 1, 1000),
        "difficulty": _match(value.get("difficulty"), WORD),
        "speed": _number(value.get("speed"), 0.1, 4),
        "score": _number(value.get("score"), 0, 100),
        "duration": _number(value.get("duration"), 0, 7200),
        "date": date,
    }


def history(value) -> list:
    if not isinstance(value, list) or len(value) > MAX_HISTORY:
        raise _bad()
    return [_history_entry(item) for item in value]


def recording(value):
    if value is None:
        return None
    if not isinstance(value, dict) or not isinstance(value.get("notes"), list) or len(value["notes"]) > MAX_NOTES:
        raise _bad()
    notes = []
    for note in value["notes"]:
        if not isinstance(note, dict):
            raise _bad()
        notes.append({"pad": _match(note.get("pad"), WORD), "velocity": _number(note.get("velocity"), 0, 1),
                      "time": _number(note.get("time"), 0, 600)})
    return {"notes": notes, "duration": _number(value.get("duration"), 0, 600)}


def _bad_score() -> Invalid:
    return Invalid("invalid_score", "成绩数据的格式不正确")


def _integer(value, low: int, high: int) -> int:
    # Every counter the judge keeps is a whole number; 87.0 is accepted as 87, 87.5 is not.
    if isinstance(value, float) and not value.is_integer():
        raise _bad_score()
    return int(_number(value, low, high, _bad_score))


def _member(value, allowed: frozenset) -> str:
    if not isinstance(value, str) or value not in allowed:
        raise _bad_score()
    return value


def item_id(value) -> str:
    if not isinstance(value, str) or not ITEM_ID.fullmatch(value):
        raise Invalid("invalid_item", "没有这首曲目")
    return value


def difficulty(value) -> str:
    """The difficulty half of a board's name: every difficulty has a board of its own."""
    if not isinstance(value, str) or value not in DIFFICULTIES:
        raise Invalid("invalid_difficulty", "难度只能是 easy（基础）或 normal（进阶）")
    return value


def board_speed(value) -> float:
    """The speed half of a board's name: every speed the page offers has a board of its own."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value not in SPEEDS:
        raise Invalid("invalid_speed", "速度只能是 0.75、1 或 1.25 倍")
    return float(value)


def visibility(value) -> str:
    """How a circle is found: private (only with its invite code), public (recommended, joined without a code) or
    featured (public, and recommended first). The service never lets an owner choose featured."""
    if not isinstance(value, str) or value not in VISIBILITIES:
        raise Invalid("invalid_visibility", "圈子只能设为私有（private）或公开（public）")
    return value


def member_cap(value, public: bool = False) -> int:
    """How many people a circle takes, its owner included; 0 means no limit. A circle strangers can join (public:
    visibility public or featured) needs a limit of 2–200."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise Invalid("invalid_member_cap", "人数上限需要是整数")
    if public and not PUBLIC_CAP_MIN <= value <= MEMBER_CAP_MAX:
        raise Invalid("invalid_member_cap", f"公开的圈子需要设人数上限，{PUBLIC_CAP_MIN}–{MEMBER_CAP_MAX} 人")
    if not 0 <= value <= MEMBER_CAP_MAX:
        raise Invalid("invalid_member_cap", f"人数上限需要在 0–{MEMBER_CAP_MAX} 之间，0 表示不限")
    return value


def score_event(value) -> dict:
    """One strike as the page's judge recorded it. A miss is not a strike: the service works those out itself.
    engine.js keeps t as null when a strike had no usable time; it counts as an extra."""
    if not isinstance(value, dict):
        raise _bad_score()
    delta, note_id, when = value.get("deltaMs"), value.get("noteId"), value.get("t")
    return {
        "pad": _member(value.get("pad"), PADS),
        "t": None if when is None else _number(when, 0, 7200, _bad_score),
        "rating": _member(value.get("rating"), RATINGS),
        "deltaMs": None if delta is None else _integer(delta, -5000, 5000),
        "noteId": None if note_id is None else _match(note_id, SHORT_ID, _bad_score),
    }


SCORE_STATS = {"score": 100, "hits": 10000, "perfect": 10000, "good": 10000, "miss": 10000, "wrong": 10000,
               "extra": 10000, "maxCombo": 10000, "total": 10000}


def score_submission(value) -> dict:
    """A finished run: which chart, every strike in order, the counters the page showed and how long it lasted."""
    if not isinstance(value, dict):
        raise _bad_score()
    events, stats = value.get("events"), value.get("stats")
    if not isinstance(events, list) or len(events) > MAX_EVENTS or not isinstance(stats, dict):
        raise _bad_score()
    speed = _number(value.get("speed"), 0.1, 4, _bad_score)
    if speed not in SPEEDS:
        raise _bad_score()
    return {
        "itemId": _match(value.get("itemId"), ITEM_ID, _bad_score),
        "difficulty": _member(value.get("difficulty"), DIFFICULTIES),
        "speed": float(speed),
        "chartHash": _match(value.get("chartHash"), HASH, _bad_score),
        "events": [score_event(event) for event in events],
        "stats": {name: _integer(stats.get(name), 0, high) for name, high in SCORE_STATS.items()},
        "duration": _number(value.get("duration"), 0, 7200, _bad_score),
    }


def circle_name(value) -> str:
    text = " ".join(unicodedata.normalize("NFC", value).split()) if isinstance(value, str) else ""
    if not 1 <= len(text) <= 30 or _unprintable(text.replace(ZERO_WIDTH_JOINER, "")):
        raise Invalid("invalid_circle_name", "圈子名称需要 1–30 个字符")
    return text


def invite_code(value) -> str:
    text = value.strip() if isinstance(value, str) else ""
    if not INVITE.fullmatch(text):
        raise Invalid("invalid_invite_code", "邀请码是 12 位字母或数字")
    return text


def instant(text) -> float | None:
    """Seconds since 1970 for an ISO moment such as the page's new Date().toISOString(); None if it is no real date."""
    try:
        moment = datetime.fromisoformat(text)
    except (TypeError, ValueError):
        return None
    return (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)).timestamp()


def timestamp(value):
    """A moment from the page, written like a history date. None stands for "not given"."""
    if value is None:
        return None
    if not isinstance(value, str) or not STAMP.fullmatch(value) or instant(value) is None:
        raise _bad()
    return value


def fav_ops(value):
    """Favourite changes made on one device, in the order they were made: an add or a remove of one item, and when."""
    if value is None:
        return None
    if not isinstance(value, list) or len(value) > MAX_FAV_OPS:
        raise _bad()
    ops = []
    for op in value:
        if not isinstance(op, dict) or op.get("op") not in ("add", "remove") or op.get("at") is None:
            raise _bad()
        ops.append({"id": _match(op.get("id"), ITEM_ID), "op": op["op"], "at": timestamp(op["at"])})
    return ops


# The three records an account keeps, each stored in a column of its own name.
DATA_FIELDS = {"favorites": favorites, "history": history, "recording": recording}
# What a page sends alongside them so that two devices merge instead of overwriting each other.
SYNC_FIELDS = {"favOps": fav_ops, "clearBefore": timestamp, "recUpdatedAt": timestamp}
