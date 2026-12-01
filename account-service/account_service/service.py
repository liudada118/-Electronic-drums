"""Account rules: codes, sessions, passwords, practice data, deletion and the admin actions. No HTTP in here."""
from __future__ import annotations

import hmac
import json
import logging
import math
import re
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from . import validation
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


def _public(row) -> dict:
    return {"id": row["id"], "phone": mask_phone(row["phone"]), "nickname": row["nickname"], "role": row["role"],
            "hasPassword": bool(row["password_hash"]), "createdAt": _iso(row["created_at"])}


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

    def put_data(self, auth: Auth, raw: dict) -> dict:
        """Replaces the given fields as a whole; the last write wins."""
        if not raw:
            raise ApiError(400, "invalid_request", "没有要保存的内容")
        texts = {}
        for name, value in raw.items():
            if name not in validation.DATA_FIELDS:
                raise ApiError(400, "invalid_request", "请求内容不符合要求")
            cleaned = validation.DATA_FIELDS[name](value)
            texts[name] = None if cleaned is None else json.dumps(cleaned, ensure_ascii=False, separators=(",", ":"))
            if texts[name] is not None and len(texts[name].encode("utf-8")) > DATA_BYTES:
                raise ApiError(413, "data_too_large", "这部分练习数据太大，无法保存")
        now = self.clock()
        user_id = auth.user["id"]
        try:
            with self.db.tx() as conn:
                conn.execute("INSERT INTO user_data (user_id, updated_at) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING",
                             (user_id, now))
                for name, text in texts.items():  # names were checked against DATA_FIELDS above
                    conn.execute(f"UPDATE user_data SET {name} = ?, updated_at = ? WHERE user_id = ?", (text, now, user_id))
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
