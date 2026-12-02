"""Account rules: codes, sessions, passwords, practice data, deletion and the admin actions. No HTTP in here."""
from __future__ import annotations

import hmac
import json
import logging
import math
import re
import secrets
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from . import judge, validation
from .config import Settings
from .db import Database
from .security import (hash_password, keyed_digest, mask_phone, new_code, new_token, token_digest, verify_password)
from .sms import SmsSender

log = logging.getLogger("beatlab.account")

CODE_TTL = 300                    # a code is valid for five minutes
CODE_INTERVAL = 60                # one code per phone and purpose per minute
CODE_DAILY_PER_PHONE = 10
CODE_HOURLY_PER_IP = 20
CODE_MAX_ATTEMPTS = 5             # wrong guesses before a code is void
VERIFY_FAILURES_PER_IP = 30       # in ten minutes
PASSWORD_FAILURES_PER_PHONE = 5   # in fifteen minutes; only password sign-in is locked, codes still work
PASSWORD_FAILURES_PER_IP = 30     # in ten minutes
MAX_SESSIONS = 10                 # per account; the oldest are signed out
DATA_BYTES = 256 * 1024           # per stored field
ACCOUNT_PURPOSES = ("password", "delete")
PERIODS = ("week", "all")
BOARD_LIMIT = 100                 # lines on any leaderboard
INVITE_LENGTH = 12
INVITE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
INVITE_TRIES = 10
FAV_LOG_LIMIT = 2000              # favourite changes remembered per account, newest first
CST = timezone(timedelta(hours=8))


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra


@dataclass(frozen=True)
class Auth:
    user: dict
    session_id: int


@dataclass(frozen=True)
class Issued:
    expires_in: int
    retry_after: int
    code: str


def _iso(stamp) -> str | None:
    return None if stamp is None else datetime.fromtimestamp(stamp, timezone.utc).isoformat(timespec="seconds")


def _text(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _not_after(moment: str, now: float) -> float:
    """A moment a device reported, never later than the service's own clock: a device whose clock runs ahead
    must not clear plays that have not happened yet or outrank changes made after it."""
    return min(validation.instant(moment), now)


def monday_00_cst(now: float) -> float:
    """The Monday 00:00 (China standard time) the current week began at, as seconds since 1970. Today counts."""
    local = datetime.fromtimestamp(now, CST)
    monday = (local - timedelta(days=local.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    return monday.timestamp()


def _public(row) -> dict:
    return {"id": row["id"], "phone": mask_phone(row["phone"]), "nickname": row["nickname"], "role": row["role"],
            "hasPassword": bool(row["password_hash"]), "onBoard": bool(row["on_board"]),
            "createdAt": _iso(row["created_at"])}


def _board_answer(period: str, item_id: str, now: float, entries: list) -> dict:
    return {"period": period, "itemId": item_id, "updatedAt": _iso(now), "entries": entries}


class AccountService:
    def __init__(self, settings: Settings, db: Database, sender: SmsSender, clock=time.time):
        self.settings = settings
        self.db = db
        self.sender = sender
        self.clock = clock
        self._purged_at = 0.0

    def startup(self) -> None:
        self.db.init()
        with self.db.tx() as conn:
            # The configuration is the only source of admin rights: no request can grant or keep them.
            admins = sorted(self.settings.admin_phones)
            conn.execute("UPDATE users SET role = 'user' WHERE role <> 'user'")
            if admins:
                conn.execute(f"UPDATE users SET role = 'admin' WHERE phone IN ({','.join('?' * len(admins))})", admins)
            self._purge(conn, self.clock())

    # ---- small helpers -------------------------------------------------------------------------------------

    def _purge(self, conn, now: float) -> None:
        conn.execute("DELETE FROM sms_codes WHERE created_at < ?", (now - 2 * 86400,))
        conn.execute("DELETE FROM rate_events WHERE created_at < ?", (now - 86400,))
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        self._purged_at = now

    def _key(self, bucket: str, value: str) -> str:
        return keyed_digest(self.settings.secret, bucket, value)[:40]

    def _recent(self, conn, bucket: str, value: str, since: float):
        row = conn.execute("SELECT COUNT(*), MAX(created_at) FROM rate_events WHERE bucket = ? AND key = ? AND created_at > ?",
                           (bucket, self._key(bucket, value), since)).fetchone()
        return row[0], row[1]

    def _mark(self, conn, bucket: str, value: str, now: float) -> int:
        return conn.execute("INSERT INTO rate_events (bucket, key, created_at) VALUES (?, ?, ?)",
                            (bucket, self._key(bucket, value), now)).lastrowid

    def _audit(self, conn, actor_id, action: str, target_id, now: float, detail: str | None = None) -> None:
        # Ids only: the log must not keep a phone number or nickname after the account is gone.
        conn.execute("INSERT INTO audit_log (actor_id, action, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?)",
                     (actor_id, action, target_id, detail, now))

    def _code_digest(self, phone: str, purpose: str, code: str) -> str:
        return keyed_digest(self.settings.secret, "code", phone, purpose, code)

    # ---- verification codes --------------------------------------------------------------------------------

    def _issue(self, phone: str, purpose: str, ip: str) -> Issued:
        now = self.clock()
        code = new_code()
        with self.db.tx() as conn:
            if now - self._purged_at > 3600:
                self._purge(conn, now)
            count, latest = self._recent(conn, "sms-interval", f"{purpose}:{phone}", now - CODE_INTERVAL)
            if count:
                wait = max(1, math.ceil(latest + CODE_INTERVAL - now))
                raise ApiError(429, "code_too_frequent", f"请 {wait} 秒后再获取验证码", retryAfter=wait)
            if self._recent(conn, "sms-day", phone, now - 86400)[0] >= CODE_DAILY_PER_PHONE:
                raise ApiError(429, "code_daily_limit", "这个手机号今天获取验证码的次数已用完，请明天再试")
            if self._recent(conn, "sms-ip", ip, now - 3600)[0] >= CODE_HOURLY_PER_IP:
                raise ApiError(429, "code_ip_limit", "获取验证码过于频繁，请稍后再试")
            # Only the newest code for a purpose can be used.
            conn.execute("UPDATE sms_codes SET consumed_at = ? WHERE phone = ? AND purpose = ? AND consumed_at IS NULL",
                         (now, phone, purpose))
            code_id = conn.execute(
                "INSERT INTO sms_codes (phone, purpose, code_hash, created_at, expires_at, ip) VALUES (?, ?, ?, ?, ?, ?)",
                (phone, purpose, self._code_digest(phone, purpose, code), now, now + CODE_TTL, ip)).lastrowid
            interval_id = self._mark(conn, "sms-interval", f"{purpose}:{phone}", now)
            self._mark(conn, "sms-day", phone, now)
            self._mark(conn, "sms-ip", ip, now)
        try:
            self.sender.send(phone, code, purpose, CODE_TTL // 60)
        except Exception as error:  # whatever the provider raised: the user can ask again right away
            log.warning("verification code was not sent: %s", type(error).__name__)
            with self.db.tx() as conn:
                conn.execute("DELETE FROM sms_codes WHERE id = ?", (code_id,))
                conn.execute("DELETE FROM rate_events WHERE id = ?", (interval_id,))
            raise ApiError(502, "sms_failed", "验证码没有发出去，请稍后再试") from None
        return Issued(CODE_TTL, CODE_INTERVAL, code)

    def _guard_verify(self, conn, ip: str, now: float) -> None:
        if self._recent(conn, "code-fail-ip", ip, now - 600)[0] >= VERIFY_FAILURES_PER_IP:
            raise ApiError(429, "too_many_attempts", "尝试次数过多，请 10 分钟后再试")

    def _consume(self, conn, phone: str, purpose: str, code: str, ip: str, now: float) -> ApiError | None:
        """Uses up the current code. A failure is returned, not raised: the caller commits the counters first."""
        row = conn.execute(
            "SELECT id, code_hash, attempts FROM sms_codes WHERE phone = ? AND purpose = ? AND consumed_at IS NULL"
            " AND expires_at > ? ORDER BY id DESC LIMIT 1", (phone, purpose, now)).fetchone()
        if row is not None and hmac.compare_digest(row["code_hash"], self._code_digest(phone, purpose, code)):
            conn.execute("UPDATE sms_codes SET consumed_at = ? WHERE id = ?", (now, row["id"]))
            return None
        self._mark(conn, "code-fail-ip", ip, now)
        if row is not None:
            attempts = row["attempts"] + 1
            exhausted = attempts >= CODE_MAX_ATTEMPTS
            conn.execute("UPDATE sms_codes SET attempts = ?, consumed_at = ? WHERE id = ?",
                         (attempts, now if exhausted else None, row["id"]))
            if exhausted:
                return ApiError(400, "code_exhausted", "验证码输错次数过多，已失效，请重新获取")
        return ApiError(400, "code_invalid", "验证码不正确或已过期")

    def send_login_code(self, phone, ip: str) -> Issued:
        # Same answer whether or not the phone has an account: signing in and signing up are one step.
        return self._issue(validation.phone(phone), "login", ip)

    def send_account_code(self, auth: Auth, purpose: str, ip: str) -> Issued:
        if purpose not in ACCOUNT_PURPOSES:
            raise ApiError(400, "invalid_request", "请求内容不符合要求")
        return self._issue(auth.user["phone"], purpose, ip)  # always the account's own phone

    # ---- sessions ------------------------------------------------------------------------------------------

    def _open_session(self, conn, user_id: int, method: str, now: float) -> str:
        token = new_token()
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?", (user_id, now))
        conn.execute("INSERT INTO sessions (token_hash, user_id, method, created_at, expires_at, last_seen_at)"
                     " VALUES (?, ?, ?, ?, ?, ?)",
                     (token_digest(token), user_id, method, now, now + self.settings.session_days * 86400, now))
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND id NOT IN"
                     " (SELECT id FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT ?)", (user_id, user_id, MAX_SESSIONS))
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, user_id))
        return token

    def login_with_code(self, phone, code, ip: str):
        phone, code = validation.phone(phone), validation.code(code)
        now = self.clock()
        token = user = None
        created = False
        with self.db.tx() as conn:
            self._guard_verify(conn, ip, now)
            failure = self._consume(conn, phone, "login", code, ip, now)
            if failure is None:
                user = conn.execute("SELECT * FROM users WHERE phone = ?", (phone,)).fetchone()
                if user is None:
                    role = "admin" if phone in self.settings.admin_phones else "user"
                    user_id = conn.execute(
                        "INSERT INTO users (phone, nickname, role, status, created_at) VALUES (?, ?, ?, 'active', ?)",
                        (phone, f"鼓手{phone[-4:]}", role, now)).lastrowid
                    self._audit(conn, user_id, "account.create", user_id, now)
                    created = True
                    user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
                if user["status"] != "active":
                    failure = ApiError(403, "account_disabled", "这个账号已被停用，如有疑问请联系管理员")
                else:
                    token = self._open_session(conn, user["id"], "code", now)
        if failure:
            raise failure
        return token, _public(user), created

    def login_with_password(self, phone, password, ip: str):
        phone = validation.phone(phone)
        if not isinstance(password, str) or not password:
            raise ApiError(400, "invalid_request", "请输入密码")
        now = self.clock()
        with self.db.tx(write=False) as conn:
            if self._recent(conn, "pwd-fail-phone", phone, now - 900)[0] >= PASSWORD_FAILURES_PER_PHONE:
                raise ApiError(429, "password_locked", "密码输错次数过多，请 15 分钟后再试，或改用验证码登录")
            if self._recent(conn, "pwd-fail-ip", ip, now - 600)[0] >= PASSWORD_FAILURES_PER_IP:
                raise ApiError(429, "too_many_attempts", "尝试次数过多，请 10 分钟后再试")
            user = conn.execute("SELECT * FROM users WHERE phone = ?", (phone,)).fetchone()
        # Outside the transaction (slow on purpose), and also run when there is nothing to compare with,
        # so the answer and its timing do not tell whether the phone has an account or a password.
        correct = verify_password(password, user["password_hash"] if user else None)
        token = None
        with self.db.tx() as conn:
            if correct:
                current = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                correct = current is not None and current["password_hash"] == user["password_hash"]
                if correct and current["status"] == "active":
                    token = self._open_session(conn, current["id"], "password", now)
            if not correct:
                self._mark(conn, "pwd-fail-phone", phone, now)
                self._mark(conn, "pwd-fail-ip", ip, now)
        if not correct:
            raise ApiError(401, "invalid_credentials", "手机号或密码不正确")
        if token is None:
            raise ApiError(403, "account_disabled", "这个账号已被停用，如有疑问请联系管理员")
        return token, _public(user)

    def authenticate(self, token: str) -> Auth:
        now = self.clock()
        with self.db.tx(write=False) as conn:
            row = conn.execute(
                "SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.* FROM sessions s"
                " JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?", (token_digest(token),)).fetchone()
        if row is None or row["expires_at"] <= now or row["status"] != "active":
            raise ApiError(401, "unauthorized", "登录已失效，请重新登录")
        if now - row["last_seen_at"] > 300:
            with self.db.tx() as conn:
                conn.execute("UPDATE sessions SET last_seen_at = ? WHERE id = ?", (now, row["session_id"]))
        return Auth(dict(row), row["session_id"])

    def logout(self, auth: Auth) -> None:
        with self.db.tx() as conn:
            conn.execute("DELETE FROM sessions WHERE id = ?", (auth.session_id,))

    # ---- the account itself --------------------------------------------------------------------------------

    def profile(self, auth: Auth) -> dict:
        return _public(auth.user)

    def rename(self, auth: Auth, nickname) -> dict:
        nickname = validation.nickname(nickname)
        with self.db.tx() as conn:
            conn.execute("UPDATE users SET nickname = ? WHERE id = ?", (nickname, auth.user["id"]))
            return _public(conn.execute("SELECT * FROM users WHERE id = ?", (auth.user["id"],)).fetchone())

    def set_password(self, auth: Auth, new_password, current_password, code, ip: str) -> dict:
        """Sets or changes the password. Proof is the current password or a text-message code, never the session alone."""
        user_id, phone = auth.user["id"], auth.user["phone"]
        new_password = validation.password(new_password, phone)
        now = self.clock()
        failure = None
        if current_password:
            with self.db.tx(write=False) as conn:
                if self._recent(conn, "pwd-fail-phone", phone, now - 900)[0] >= PASSWORD_FAILURES_PER_PHONE:
                    raise ApiError(429, "password_locked", "密码输错次数过多，请 15 分钟后再试，或改用验证码验证")
            if not verify_password(str(current_password), auth.user["password_hash"]):
                with self.db.tx() as conn:
                    self._mark(conn, "pwd-fail-phone", phone, now)
                raise ApiError(403, "wrong_password", "当前密码不正确")
        elif code:
            code = validation.code(code)
        else:
            raise ApiError(400, "verification_required", "请输入当前密码或短信验证码")
        hashed = hash_password(new_password)
        with self.db.tx() as conn:
            if not current_password:
                self._guard_verify(conn, ip, now)
                failure = self._consume(conn, phone, "password", code, ip, now)
            if failure is None:
                conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hashed, user_id))
                # Whoever else was signed in has to sign in again.
                conn.execute("DELETE FROM sessions WHERE user_id = ? AND id <> ?", (user_id, auth.session_id))
                self._audit(conn, user_id, "password.change" if auth.user["password_hash"] else "password.set", user_id, now)
                user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if failure:
            raise failure
        return _public(user)

    def get_data(self, auth: Auth) -> dict:
        with self.db.tx(write=False) as conn:
            row = conn.execute("SELECT * FROM user_data WHERE user_id = ?", (auth.user["id"],)).fetchone()
        stored = {name: json.loads(row[name]) if row and row[name] is not None else None for name in validation.DATA_FIELDS}
        return {"favorites": stored["favorites"] or [], "history": stored["history"] or [],
                "recording": stored["recording"], "updatedAt": _iso(row["updated_at"]) if row else None}

    @staticmethod
    def _merge_favorites(favorites: list, log: dict, ops: list, now: float) -> tuple[list, dict]:
        """Each item ends up as the latest change to it says, whichever device made that change. The log keeps the
        latest change per item, so a device that comes back online late cannot undo a newer add or remove."""
        merged, log = dict.fromkeys(favorites), dict(log)   # dict: an ordered set
        for op in ops:
            at = _not_after(op["at"], now)
            known = log.get(op["id"])
            if known is not None and at < known["at"]:
                continue
            log[op["id"]] = {"op": op["op"], "at": at}
            if op["op"] == "add":
                merged.setdefault(op["id"])
            else:
                merged.pop(op["id"], None)
        if len(log) > FAV_LOG_LIMIT:  # the oldest changes are the least likely to meet a late device
            log = dict(sorted(log.items(), key=lambda item: item[1]["at"], reverse=True)[:FAV_LOG_LIMIT])
        return list(merged)[:validation.MAX_FAVORITES], log

    @staticmethod
    def _merge_history(stored: list, incoming: list, clear_before: float | None) -> list:
        """Both lists, each entry once (by id), newest first, without anything older than the last clear."""
        entries, seen = [], set()
        for entry in stored + incoming:
            if entry["id"] in seen:
                continue
            seen.add(entry["id"])
            if clear_before is None or (validation.instant(entry["date"]) or 0) >= clear_before:
                entries.append(entry)
        entries.sort(key=lambda entry: validation.instant(entry["date"]) or 0, reverse=True)  # a date that cannot be read: oldest
        return entries[:validation.MAX_HISTORY]

    def _merge_data(self, stored: dict, incoming: dict, now: float) -> dict:
        """Two devices, one account. Favourites merge by their changes, history as a union, the recording by which
        device saved it later. A record sent without that information (favOps, clearBefore, recUpdatedAt) replaces
        what was stored, as it always did: a page from before the merge keeps working."""
        merged = dict(stored)
        if incoming.get("favOps") is not None:
            merged["favorites"], merged["fav_ops"] = self._merge_favorites(stored["favorites"] or [], stored["fav_ops"],
                                                                           incoming["favOps"], now)
        elif "favorites" in incoming:
            merged["favorites"] = incoming["favorites"]

        if incoming.get("clearBefore") is not None:
            # A clear outlives the request that made it: what is older never comes back, from any device.
            cutoff = _not_after(incoming["clearBefore"], now)
            merged["clear_before"] = cutoff if stored["clear_before"] is None else max(stored["clear_before"], cutoff)
            merged["history"] = self._merge_history(stored["history"] or [], incoming.get("history") or [],
                                                    merged["clear_before"])
        elif "history" in incoming:
            merged["history"] = incoming["history"]

        if "recording" in incoming:
            if incoming.get("recUpdatedAt") is None:  # last write wins, and it is the latest one from now on
                merged["recording"], merged["rec_updated_at"] = incoming["recording"], now
            else:
                saved_at = _not_after(incoming["recUpdatedAt"], now)
                if stored["rec_updated_at"] is None or saved_at > stored["rec_updated_at"]:
                    merged["recording"], merged["rec_updated_at"] = incoming["recording"], saved_at
        return merged

    def put_data(self, auth: Auth, raw: dict) -> dict:
        """Saves what the page sent. Two devices are merged (see _merge_data) instead of the last write winning."""
        if not raw:
            raise ApiError(400, "invalid_request", "没有要保存的内容")
        incoming = {}
        for name, value in raw.items():
            check = validation.DATA_FIELDS.get(name) or validation.SYNC_FIELDS.get(name)
            if check is None:
                raise ApiError(400, "invalid_request", "请求内容不符合要求")
            incoming[name] = check(value)
            # Merging never grows a record past this: favourites and history keep their caps.
            if name in validation.DATA_FIELDS and len(_text(incoming[name]).encode("utf-8")) > DATA_BYTES:
                raise ApiError(413, "data_too_large", "这部分练习数据太大，无法保存")
        now = self.clock()
        user_id = auth.user["id"]
        try:
            with self.db.tx() as conn:
                conn.execute("INSERT INTO user_data (user_id, updated_at) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING",
                             (user_id, now))
                row = conn.execute("SELECT * FROM user_data WHERE user_id = ?", (user_id,)).fetchone()
                stored = {name: None if row[name] is None else json.loads(row[name]) for name in validation.DATA_FIELDS}
                stored.update(fav_ops=json.loads(row["fav_ops"]) if row["fav_ops"] else {},
                              clear_before=row["clear_before"], rec_updated_at=row["rec_updated_at"])
                merged = self._merge_data(stored, incoming, now)
                conn.execute("UPDATE user_data SET favorites = ?, history = ?, recording = ?, fav_ops = ?, clear_before = ?,"
                             " rec_updated_at = ?, updated_at = ? WHERE user_id = ?",
                             (*(None if merged[name] is None else _text(merged[name]) for name in validation.DATA_FIELDS),
                              _text(merged["fav_ops"]) if merged["fav_ops"] else None, merged["clear_before"],
                              merged["rec_updated_at"], now, user_id))
        except sqlite3.IntegrityError:  # the account was deleted while this request was on its way
            raise ApiError(401, "unauthorized", "登录已失效，请重新登录") from None
        return {"updatedAt": _iso(now)}

    def _remove_user(self, conn, user_id: int, phone: str) -> None:
        conn.execute("DELETE FROM sms_codes WHERE phone = ?", (phone,))
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))  # sessions and practice data go with it (cascade)

    def delete_account(self, auth: Auth, code, ip: str) -> None:
        code = validation.code(code)
        now = self.clock()
        user_id, phone = auth.user["id"], auth.user["phone"]
        with self.db.tx() as conn:
            self._guard_verify(conn, ip, now)
            failure = self._consume(conn, phone, "delete", code, ip, now)
            if failure is None:
                self._remove_user(conn, user_id, phone)
                self._audit(conn, user_id, "account.delete", user_id, now)
        if failure:
            raise failure

    # ---- scores and leaderboards ----------------------------------------------------------------------------

    def submit_score(self, auth: Auth, raw) -> dict:
        """A finished run counts only after the service plays its strikes through the judge itself."""
        body = validation.score_submission(raw)
        item_id, difficulty, speed = body["itemId"], body["difficulty"], body["speed"]
        # A lesson can share its bare id with a song ('pulse'); the chart the page played tells which one it was.
        chart, lesson = judge.get_chart(item_id, difficulty, speed), judge.get_lesson_chart(item_id, difficulty, speed)
        played_lesson = lesson is not None and (chart is None or lesson["hash"] == body["chartHash"])
        if judge.blacklisted(item_id) or played_lesson or (chart is not None and chart.get("isLesson")):
            raise ApiError(403, "item_not_ranked", "这首曲目不参加排行榜")
        if chart is None:
            raise ApiError(404, "chart_not_found", "没有这份谱面")
        if body["chartHash"] != chart["hash"]:
            raise ApiError(400, "chart_mismatch", "谱面与服务器不一致，请刷新后再试")
        result = judge.rejudge(chart, body["events"], speed, item_id)
        if abs(result["score"] - body["stats"]["score"]) > 1:
            raise ApiError(400, "score_mismatch", "成绩核对未通过")
        if body["duration"] < chart["duration"] * 0.6:
            raise ApiError(400, "too_short", "演奏时间过短")
        now = self.clock()
        with self.db.tx() as conn:
            score_id = conn.execute(
                "INSERT INTO score_submissions (user_id, item_id, difficulty, speed, score, hits, perfect, good_, miss,"
                " wrong, extra, max_combo, total, chart_hash, submitted_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (auth.user["id"], item_id, difficulty, speed, result["score"], result["hits"], result["perfect"],
                 result["good"], result["miss"], result["wrong"], result["extra"], result["maxCombo"], result["total"],
                 chart["hash"], now)).lastrowid
        # The counters of the replay, not the ones the page claimed.
        return {"id": score_id, "itemId": item_id, "difficulty": difficulty, "speed": speed, "score": result["score"],
                "hits": result["hits"], "perfect": result["perfect"], "good": result["good"], "miss": result["miss"],
                "wrong": result["wrong"], "extra": result["extra"], "maxCombo": result["maxCombo"],
                "total": result["total"], "submittedAt": _iso(now)}

    @staticmethod
    def _since(period: str, now: float) -> float:
        if period not in PERIODS:
            raise ApiError(400, "invalid_period", "榜单周期只能是 week 或 all")
        return monday_00_cst(now) if period == "week" else 0

    def _board(self, conn, item_id: str, period: str, now: float, circle_id: int | None = None) -> dict:
        """One line per person, their best run only. A public board leaves out everyone who opted out;
        a circle board shows every member either way. updatedAt is when this answer was made."""
        since = self._since(period, now)
        if judge.blacklisted(item_id):
            return _board_answer(period, item_id, now, [])
        # A disabled account is off every board: disabling is how an admin takes down an unsuitable nickname.
        join, where, params = "", ["s.item_id = ?", "s.submitted_at >= ?", "u.status = 'active'"], [item_id, since]
        if circle_id is None:
            where.append("u.on_board = 1")
        else:
            join = " JOIN circle_members m ON m.user_id = s.user_id AND m.circle_id = ?"
            params.insert(0, circle_id)
        # At the same score, whoever got there first stands higher.
        rows = conn.execute(
            "SELECT user_id, nickname, score, hits, max_combo, submitted_at FROM (SELECT s.id, s.user_id, u.nickname,"
            " s.score, s.hits, s.max_combo, s.submitted_at, ROW_NUMBER() OVER (PARTITION BY s.user_id"
            " ORDER BY s.score DESC, s.submitted_at, s.id) AS place FROM score_submissions s"
            " JOIN users u ON u.id = s.user_id" + join + " WHERE " + " AND ".join(where) + ")"
            " WHERE place = 1 ORDER BY score DESC, submitted_at, id LIMIT ?", (*params, BOARD_LIMIT)).fetchall()
        entries = [{"rank": rank, "userId": row["user_id"], "nickname": row["nickname"], "score": row["score"],
                    "hits": row["hits"], "maxCombo": row["max_combo"], "submittedAt": _iso(row["submitted_at"])}
                   for rank, row in enumerate(rows, 1)]
        return _board_answer(period, item_id, now, entries)

    def get_leaderboard(self, item_id, period: str = "all") -> dict:
        """The public board. Anyone may read it; players who opted out are not on it."""
        item_id = validation.item_id(item_id)
        with self.db.tx(write=False) as conn:
            return self._board(conn, item_id, period, self.clock())

    def get_my_best(self, auth: Auth, item_id, period: str = "all") -> dict | None:
        """The player's own best, on or off the public board."""
        item_id = validation.item_id(item_id)
        since = self._since(period, self.clock())
        row = None
        if not judge.blacklisted(item_id):
            with self.db.tx(write=False) as conn:
                row = conn.execute(
                    "SELECT * FROM score_submissions WHERE user_id = ? AND item_id = ? AND submitted_at >= ?"
                    " ORDER BY score DESC, submitted_at, id LIMIT 1", (auth.user["id"], item_id, since)).fetchone()
        if row is None:
            return None
        return {"score": row["score"], "hits": row["hits"], "maxCombo": row["max_combo"],
                "difficulty": row["difficulty"], "speed": row["speed"], "submittedAt": _iso(row["submitted_at"])}

    def toggle_board(self, auth: Auth, on_board: bool) -> dict:
        with self.db.tx() as conn:
            conn.execute("UPDATE users SET on_board = ? WHERE id = ?", (1 if on_board else 0, auth.user["id"]))
            user = conn.execute("SELECT * FROM users WHERE id = ?", (auth.user["id"],)).fetchone()
        return _public(user)

    # ---- circles --------------------------------------------------------------------------------------------

    @staticmethod
    def _invite_code() -> str:
        return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(INVITE_LENGTH))

    @staticmethod
    def _circle_view(row, members: int) -> dict:
        return {"id": row["id"], "name": row["name"], "ownerId": row["owner_id"], "inviteCode": row["invite_code"],
                "memberCount": members, "createdAt": _iso(row["created_at"])}

    @staticmethod
    def _circle(conn, circle_id: int):
        row = conn.execute("SELECT * FROM circles WHERE id = ?", (circle_id,)).fetchone()
        if row is None:
            raise ApiError(404, "circle_not_found", "没有这个圈子")
        return row

    @staticmethod
    def _members(conn, circle_id: int) -> int:
        return conn.execute("SELECT COUNT(*) FROM circle_members WHERE circle_id = ?", (circle_id,)).fetchone()[0]

    @staticmethod
    def _member_of(conn, circle, user_id: int) -> bool:
        return circle["owner_id"] == user_id or conn.execute(
            "SELECT 1 FROM circle_members WHERE circle_id = ? AND user_id = ?", (circle["id"], user_id)).fetchone() is not None

    def _require_member(self, conn, circle, user_id: int) -> None:
        if not self._member_of(conn, circle, user_id):
            raise ApiError(403, "not_member", "你还不在这个圈子里")

    @staticmethod
    def _require_owner(circle, user_id: int) -> None:
        if circle["owner_id"] != user_id:
            raise ApiError(403, "not_owner", "只有圈子的创建者可以这样做")

    def create_circle(self, auth: Auth, name) -> dict:
        name, now, user_id = validation.circle_name(name), self.clock(), auth.user["id"]
        with self.db.tx() as conn:
            for _ in range(INVITE_TRIES):
                invite_code = self._invite_code()
                taken = conn.execute("SELECT 1 FROM circles WHERE invite_code = ?", (invite_code,)).fetchone()
                if taken is not None:
                    continue
                circle_id = conn.execute("INSERT INTO circles (name, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?)",
                                         (name, user_id, invite_code, now)).lastrowid
                conn.execute("INSERT INTO circle_members (circle_id, user_id, joined_at) VALUES (?, ?, ?)",
                             (circle_id, user_id, now))  # the creator is a member from the start
                row = conn.execute("SELECT * FROM circles WHERE id = ?", (circle_id,)).fetchone()
                return self._circle_view(row, 1)
        raise ApiError(500, "server_error", "服务出错了，请稍后再试")

    def list_circles(self, auth: Auth) -> list:
        user_id = auth.user["id"]
        with self.db.tx(write=False) as conn:
            rows = conn.execute(
                "SELECT c.*, (SELECT COUNT(*) FROM circle_members m WHERE m.circle_id = c.id) AS members FROM circles c"
                " WHERE c.owner_id = ? OR c.id IN (SELECT circle_id FROM circle_members WHERE user_id = ?)"
                " ORDER BY c.id", (user_id, user_id)).fetchall()
        return [self._circle_view(row, row["members"]) for row in rows]

    def join_circle(self, auth: Auth, invite_code) -> dict:
        code, now, user_id = validation.invite_code(invite_code), self.clock(), auth.user["id"]
        with self.db.tx() as conn:
            circle = conn.execute("SELECT * FROM circles WHERE invite_code = ?", (code,)).fetchone()
            if circle is None:
                raise ApiError(404, "circle_not_found", "没有这个邀请码")
            # Joining twice is not an error: the same answer, with one membership.
            conn.execute("INSERT INTO circle_members (circle_id, user_id, joined_at) VALUES (?, ?, ?)"
                         " ON CONFLICT (circle_id, user_id) DO NOTHING", (circle["id"], user_id, now))
            return self._circle_view(circle, self._members(conn, circle["id"]))

    def get_circle(self, auth: Auth, circle_id: int) -> dict:
        with self.db.tx(write=False) as conn:
            circle = self._circle(conn, circle_id)
            self._require_member(conn, circle, auth.user["id"])
            members = self._members(conn, circle_id)
            rows = conn.execute(
                "SELECT m.user_id, u.nickname, m.joined_at FROM circle_members m JOIN users u ON u.id = m.user_id"
                " WHERE m.circle_id = ? ORDER BY m.joined_at, m.user_id", (circle_id,)).fetchall()
        return {"circle": self._circle_view(circle, members),
                "members": [{"userId": row["user_id"], "nickname": row["nickname"], "joinedAt": _iso(row["joined_at"])}
                            for row in rows]}

    def disband_circle(self, auth: Auth, circle_id: int) -> None:
        with self.db.tx() as conn:
            circle = self._circle(conn, circle_id)
            self._require_owner(circle, auth.user["id"])
            conn.execute("DELETE FROM circles WHERE id = ?", (circle_id,))  # its members go with it (cascade)

    def leave_circle(self, auth: Auth, circle_id: int) -> None:
        with self.db.tx() as conn:
            circle = self._circle(conn, circle_id)
            self._require_member(conn, circle, auth.user["id"])
            if circle["owner_id"] == auth.user["id"]:
                raise ApiError(400, "owner_cannot_leave", "创建者不能退出圈子，只能解散")
            conn.execute("DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?", (circle_id, auth.user["id"]))

    def kick_member(self, auth: Auth, circle_id: int, target_user_id: int) -> None:
        with self.db.tx() as conn:
            circle = self._circle(conn, circle_id)
            self._require_owner(circle, auth.user["id"])
            if target_user_id == circle["owner_id"]:
                raise ApiError(400, "cannot_kick_owner", "创建者不能移出自己")
            removed = conn.execute("DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?",
                                   (circle_id, target_user_id)).rowcount
            if not removed:
                raise ApiError(404, "member_not_found", "这个人不在圈子里")

    def get_circle_leaderboard(self, auth: Auth, circle_id: int, item_id, period: str = "all") -> dict:
        item_id = validation.item_id(item_id)
        with self.db.tx(write=False) as conn:
            circle = self._circle(conn, circle_id)
            self._require_member(conn, circle, auth.user["id"])
            return self._board(conn, item_id, period, self.clock(), circle_id)

    # ---- admin ---------------------------------------------------------------------------------------------

    @staticmethod
    def _require_admin(auth: Auth) -> None:
        if auth.user["role"] != "admin":
            raise ApiError(403, "forbidden", "需要管理员权限")

    @staticmethod
    def _admin_view(row, sessions: int) -> dict:
        return {**_public(row), "status": row["status"], "lastLoginAt": _iso(row["last_login_at"]), "sessions": sessions}

    def _sessions(self, conn, user_id: int, now: float) -> int:
        return conn.execute("SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?", (user_id, now)).fetchone()[0]

    def admin_users(self, auth: Auth, query: str = "", status: str = "", page: int = 1, page_size: int = 20) -> dict:
        self._require_admin(auth)
        now = self.clock()
        where, params = [], []
        query = (query or "").strip()
        if re.fullmatch(r"[0-9]{11}", query):
            where.append("phone = ?")
            params.append(query)
        elif re.fullmatch(r"[0-9]{4}", query):
            where.append("phone LIKE ?")
            params.append("%" + query)
        elif query:
            where.append("nickname LIKE ? ESCAPE '\\'")
            params.append("%" + re.sub(r"([\\%_])", r"\\\1", query) + "%")
        if status in ("active", "disabled"):
            where.append("status = ?")
            params.append(status)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        with self.db.tx(write=False) as conn:
            total = conn.execute("SELECT COUNT(*) FROM users" + clause, params).fetchone()[0]
            rows = conn.execute("SELECT * FROM users" + clause + " ORDER BY id DESC LIMIT ? OFFSET ?",
                                (*params, page_size, (page - 1) * page_size)).fetchall()
            items = [self._admin_view(row, self._sessions(conn, row["id"], now)) for row in rows]
        return {"items": items, "total": total, "page": page, "pageSize": page_size}

    def admin_act(self, auth: Auth, user_id: int, action: str) -> dict | None:
        """disable / enable / logout / clear-password / delete on an ordinary account; every call is written to the audit log."""
        self._require_admin(auth)
        now = self.clock()
        with self.db.tx() as conn:
            target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if target is None:
                raise ApiError(404, "user_not_found", "没有这个账号")
            if target["role"] == "admin":
                raise ApiError(403, "target_is_admin", "不能在这里操作管理员账号；请先在服务端配置里取消其管理员身份")
            if action == "disable":
                conn.execute("UPDATE users SET status = 'disabled' WHERE id = ?", (user_id,))
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            elif action == "enable":
                conn.execute("UPDATE users SET status = 'active' WHERE id = ?", (user_id,))
            elif action == "logout":
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            elif action == "clear-password":
                conn.execute("UPDATE users SET password_hash = NULL WHERE id = ?", (user_id,))
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            elif action == "delete":
                self._remove_user(conn, user_id, target["phone"])
            else:
                raise ApiError(404, "not_found", "没有这个操作")
            self._audit(conn, auth.user["id"], "admin." + action, user_id, now)
            if action == "delete":
                return None
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return self._admin_view(row, self._sessions(conn, user_id, now))

    def admin_audit(self, auth: Auth, page: int = 1, page_size: int = 50) -> dict:
        self._require_admin(auth)
        with self.db.tx(write=False) as conn:
            total = conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
            rows = conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?",
                                (page_size, (page - 1) * page_size)).fetchall()
        items = [{"id": row["id"], "actorId": row["actor_id"], "action": row["action"], "targetId": row["target_id"],
                  "createdAt": _iso(row["created_at"])} for row in rows]
        return {"items": items, "total": total, "page": page, "pageSize": page_size}
