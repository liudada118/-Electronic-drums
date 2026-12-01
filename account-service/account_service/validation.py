"""What the service accepts. Practice data is rebuilt field by field: unknown keys are dropped, wrong types rejected."""
from __future__ import annotations

import math
import re
import unicodedata

from .config import PHONE

ITEM_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")
SHORT_ID = re.compile(r"[A-Za-z0-9_-]{1,40}")
CODE = re.compile(r"[0-9]{6}")
WORD = re.compile(r"[A-Za-z]{1,12}")
MAX_FAVORITES = 500
MAX_HISTORY = 100
MAX_NOTES = 6000
ZERO_WIDTH_JOINER = chr(0x200D)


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


def _bad() -> Invalid:
    return Invalid("invalid_data", "练习数据的格式不正确")


def _number(value, low: float, high: float):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise _bad()
    return value


def _match(value, pattern: re.Pattern) -> str:
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise _bad()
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


DATA_FIELDS = {"favorites": favorites, "history": history, "recording": recording}
