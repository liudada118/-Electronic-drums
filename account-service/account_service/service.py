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
ADMIN_SESSION_HOURS = 12          # the fixed admin account signs in again every working day
ADMIN_FAILURES = 10               # wrong passwords for the fixed admin account in fifteen minutes, from anywhere
ADMIN_MAX_SESSIONS = 5
LICENSE_WARNING_DAYS = 30         # an active license this close to its end is shown as "expiring"
SONG_STATUSES = ("draft", "published", "archived")
DIFFICULTIES = ("easy", "normal", "hard", "expert")
LICENSE_STATES = ("active", "expiring", "pending", "expired", "revoked")  # best first
CHART_BYTES = 256 * 1024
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
    kind: str = "user"  # user sessions live in `sessions`, fixed-admin sessions in `admin_sessions`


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
        conn.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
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

    def admin_login(self, username, password, ip: str):
        """The fixed admin account from the configuration: user name and password, no phone and no text message."""
        if not self.settings.admin_user:
            raise ApiError(403, "admin_login_disabled", "这个服务没有配置固定管理员账号")
        if not isinstance(username, str) or not username or not isinstance(password, str) or not password:
            raise ApiError(400, "invalid_request", "请输入用户名和密码")
        now = self.clock()
        with self.db.tx(write=False) as conn:
            if self._recent(conn, "admin-fail", "account", now - 900)[0] >= ADMIN_FAILURES:
                raise ApiError(429, "password_locked", "密码输错次数过多，请 15 分钟后再试")
            if self._recent(conn, "admin-fail-ip", ip, now - 600)[0] >= PASSWORD_FAILURES_PER_IP:
                raise ApiError(429, "too_many_attempts", "尝试次数过多，请 10 分钟后再试")
        # Both halves are always checked (the hash is slow on purpose), so the answer and its timing
        # do not tell which one was wrong.
        name_ok = hmac.compare_digest(username.encode("utf-8"), self.settings.admin_user.encode("utf-8"))
        correct = verify_password(password, self.settings.admin_password_hash) and name_ok
        token = None
        with self.db.tx() as conn:
            if correct:
                token = new_token()
                conn.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
                conn.execute("INSERT INTO admin_sessions (token_hash, credential, created_at, expires_at, last_seen_at)"
                             " VALUES (?, ?, ?, ?, ?)",
                             (token_digest(token), self._admin_credential(), now, now + ADMIN_SESSION_HOURS * 3600, now))
                conn.execute("DELETE FROM admin_sessions WHERE id NOT IN"
                             " (SELECT id FROM admin_sessions ORDER BY id DESC LIMIT ?)", (ADMIN_MAX_SESSIONS,))
                self._audit(conn, 0, "admin.login", None, now)
            else:
                self._mark(conn, "admin-fail", "account", now)
                self._mark(conn, "admin-fail-ip", ip, now)
        if token is None:
            raise ApiError(401, "invalid_credentials", "用户名或密码不正确")
        return token, self._fixed_admin(now)

    def _admin_credential(self) -> str:
        # Ties a session to the account it was opened with: a new user name or password ends the old sessions.
        return keyed_digest(self.settings.secret, "admin", self.settings.admin_user, self.settings.admin_password_hash)[:40]

    def _fixed_admin(self, created_at: float) -> dict:
        # id 0 never belongs to an account (ids start at 1): it marks the fixed admin in the audit log.
        return {"id": 0, "phone": "", "nickname": self.settings.admin_user, "role": "admin", "hasPassword": True,
                "createdAt": _iso(created_at)}

    def authenticate(self, token: str) -> Auth:
        now = self.clock()
        digest = token_digest(token)
        with self.db.tx(write=False) as conn:
            admin = conn.execute("SELECT * FROM admin_sessions WHERE token_hash = ?", (digest,)).fetchone()
        if admin is not None:
            # Removing the fixed account from the configuration, or changing its password, ends its open sessions.
            if (not self.settings.admin_user or admin["expires_at"] <= now
                    or not hmac.compare_digest(admin["credential"], self._admin_credential())):
                raise ApiError(401, "unauthorized", "登录已失效，请重新登录")
            if now - admin["last_seen_at"] > 300:
                with self.db.tx() as conn:
                    conn.execute("UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?", (now, admin["id"]))
            user = {"id": 0, "phone": "", "nickname": self.settings.admin_user, "role": "admin",
                    "password_hash": None, "status": "active", "created_at": admin["created_at"],
                    "last_login_at": admin["created_at"]}
            return Auth(user, admin["id"], "admin")
        with self.db.tx(write=False) as conn:
            row = conn.execute(
                "SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.* FROM sessions s"
                " JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?", (digest,)).fetchone()
        if row is None or row["expires_at"] <= now or row["status"] != "active":
            raise ApiError(401, "unauthorized", "登录已失效，请重新登录")
        if now - row["last_seen_at"] > 300:
            with self.db.tx() as conn:
                conn.execute("UPDATE sessions SET last_seen_at = ? WHERE id = ?", (now, row["session_id"]))
        return Auth(dict(row), row["session_id"])

    def logout(self, auth: Auth) -> None:
        table = "admin_sessions" if auth.kind == "admin" else "sessions"
        with self.db.tx() as conn:
            conn.execute(f"DELETE FROM {table} WHERE id = ?", (auth.session_id,))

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
        # The console is for administrators only, and they need the whole number to find an account; the member's
        # own profile stays masked. Passwords are never part of this view.
        return {"id": row["id"], "phone": row["phone"], "nickname": row["nickname"], "role": row["role"],
                "hasPassword": bool(row["password_hash"]), "createdAt": _iso(row["created_at"]),
                "status": row["status"], "lastLoginAt": _iso(row["last_login_at"]), "sessions": sessions}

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
        # detail: a song title, an authorising party or a chart version; never anything about a person.
        items = [{"id": row["id"], "actorId": row["actor_id"], "action": row["action"], "targetId": row["target_id"],
                  "detail": row["detail"], "createdAt": _iso(row["created_at"])} for row in rows]
        return {"items": items, "total": total, "page": page, "pageSize": page_size}

    # ---- content library: songs, licenses, chart versions ---------------------------------------------------
    # A song is on the shelf ("live") only while it is published AND covered by a license that is in effect.
    # Nothing here deletes or unpublishes on its own: a lapsed license shows up as "published, not live".

    @staticmethod
    def _license_state(row, now: float) -> str:
        if row["status"] == "revoked":
            return "revoked"
        if row["starts_at"] is not None and row["starts_at"] > now:
            return "pending"
        if row["expires_at"] is not None and row["expires_at"] <= now:
            return "expired"
        if row["expires_at"] is not None and row["expires_at"] <= now + LICENSE_WARNING_DAYS * 86400:
            return "expiring"
        return "active"

    def _coverage(self, licenses, now: float):
        """The best state among a song's licenses and the license that gives it; among equals the longest lasting."""
        best = None
        for row in licenses:
            state = self._license_state(row, now)
            lasts = math.inf if row["expires_at"] is None else row["expires_at"]
            key = (LICENSE_STATES.index(state), -lasts)
            if best is None or key < best[0]:
                best = (key, state, row)
        return ("none", None) if best is None else (best[1], best[2])

    def _song_licensed(self, conn, song_id: int, now: float) -> bool:
        return conn.execute(
            "SELECT 1 FROM licenses WHERE song_id = ? AND status = 'active' AND (starts_at IS NULL OR starts_at <= ?)"
            " AND (expires_at IS NULL OR expires_at > ?) LIMIT 1", (song_id, now, now)).fetchone() is not None

    def _license_view(self, row, now: float) -> dict:
        return {"id": row["id"], "songId": row["song_id"], "provider": row["provider"],
                "licenseType": row["license_type"], "startsAt": _iso(row["starts_at"]),
                "expiresAt": _iso(row["expires_at"]), "status": row["status"], "note": row["note"],
                "state": self._license_state(row, now)}

    @staticmethod
    def _chart_view(row) -> dict:
        return {"id": row["id"], "songId": row["song_id"], "version": row["version"],
                "difficulty": row["difficulty"], "noteCount": row["note_count"], "durationMs": row["duration_ms"],
                "status": row["status"], "hasData": row["data"] is not None,
                "createdAt": _iso(row["created_at"]), "publishedAt": _iso(row["published_at"])}

    def _song_view(self, conn, row, now: float, detail: bool = False) -> dict:
        licenses = conn.execute("SELECT * FROM licenses WHERE song_id = ? ORDER BY id DESC", (row["id"],)).fetchall()
        state, current = self._coverage(licenses, now)
        charts = conn.execute("SELECT COUNT(*), SUM(status = 'published') FROM charts WHERE song_id = ?",
                              (row["id"],)).fetchone()
        view = {
            "id": row["id"], "title": row["title"], "artist": row["artist"], "bpm": row["bpm"],
            "difficulty": row["difficulty"], "status": row["status"], "audioUrl": row["audio_url"],
            "coverUrl": row["cover_url"], "tags": [part for part in row["tags"].split(",") if part],
            "createdAt": _iso(row["created_at"]), "updatedAt": _iso(row["updated_at"]),
            "publishedAt": _iso(row["published_at"]), "charts": charts[0], "publishedCharts": charts[1] or 0,
            "licenseState": state, "license": None if current is None else self._license_view(current, now),
            "live": row["status"] == "published" and state in ("active", "expiring"),
        }
        if detail:
            view["licenseList"] = [self._license_view(item, now) for item in licenses]
            view["chartList"] = [self._chart_view(chart) for chart in conn.execute(
                "SELECT * FROM charts WHERE song_id = ? ORDER BY version DESC", (row["id"],)).fetchall()]
        return view

    def _song(self, conn, song_id: int):
        row = conn.execute("SELECT * FROM songs WHERE id = ?", (song_id,)).fetchone()
        if row is None:
            raise ApiError(404, "song_not_found", "没有这首歌曲")
        return row

    def admin_profile(self, auth: Auth) -> dict:
        self._require_admin(auth)
        return self._fixed_admin(auth.user["created_at"]) if auth.kind == "admin" else _public(auth.user)

    def admin_songs(self, auth: Auth, query: str = "", status: str = "", page: int = 1, page_size: int = 20) -> dict:
        self._require_admin(auth)
        now = self.clock()
        where, params = [], []
        query = (query or "").strip()
        if query:
            where.append("(title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\')")
            pattern = "%" + re.sub(r"([\\%_])", r"\\\1", query) + "%"
            params.extend((pattern, pattern))
        if status in SONG_STATUSES:
            where.append("status = ?")
            params.append(status)
        clause = (" WHERE " + " AND ".join(where)) if where else ""
        with self.db.tx(write=False) as conn:
            total = conn.execute("SELECT COUNT(*) FROM songs" + clause, params).fetchone()[0]
            rows = conn.execute("SELECT * FROM songs" + clause + " ORDER BY id DESC LIMIT ? OFFSET ?",
                                (*params, page_size, (page - 1) * page_size)).fetchall()
            items = [self._song_view(conn, row, now) for row in rows]
        return {"items": items, "total": total, "page": page, "pageSize": page_size}

    def admin_song(self, auth: Auth, song_id: int) -> dict:
        self._require_admin(auth)
        with self.db.tx(write=False) as conn:
            return self._song_view(conn, self._song(conn, song_id), self.clock(), detail=True)

    @staticmethod
    def _song_values(body: dict) -> dict:
        values = {}
        if "title" in body:
            values["title"] = validation.text(body["title"], "歌曲名", 120, required=True)
        if "artist" in body:
            values["artist"] = validation.text(body["artist"], "艺人", 120)
        if "bpm" in body:
            values["bpm"] = validation.integer(body["bpm"], "BPM", 30, 300)
        if "difficulty" in body:
            values["difficulty"] = validation.choice(body["difficulty"], "难度", DIFFICULTIES)
        if "audioUrl" in body:
            values["audio_url"] = validation.url(body["audioUrl"], "音频地址")
        if "coverUrl" in body:
            values["cover_url"] = validation.url(body["coverUrl"], "封面地址")
        if "tags" in body:
            values["tags"] = ",".join(tag.replace(",", " ") for tag in validation.text_list(body["tags"], "标签", 20, 40))
        return values

    def admin_song_create(self, auth: Auth, body: dict) -> dict:
        """A new song is always a draft: it goes on the shelf in a second step, once it has a license."""
        self._require_admin(auth)
        values = self._song_values(body)
        if "title" not in values:
            raise ApiError(400, "invalid_request", "请填写歌曲名")
        now = self.clock()
        with self.db.tx() as conn:
            song_id = conn.execute(
                "INSERT INTO songs (title, artist, bpm, difficulty, status, audio_url, cover_url, tags, created_at, updated_at)"
                " VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)",
                (values["title"], values.get("artist", ""), values.get("bpm"), values.get("difficulty", "normal"),
                 values.get("audio_url", ""), values.get("cover_url", ""), values.get("tags", ""), now, now)).lastrowid
            self._audit(conn, auth.user["id"], "song.create", song_id, now, values["title"])
            return self._song_view(conn, self._song(conn, song_id), now, detail=True)

    def admin_song_update(self, auth: Auth, song_id: int, body: dict) -> dict:
        self._require_admin(auth)
        values = self._song_values(body)
        status = body.get("status")
        now = self.clock()
        with self.db.tx() as conn:
            row = self._song(conn, song_id)
            action = "song.update"
            if status is not None and status != row["status"]:
                validation.choice(status, "状态", SONG_STATUSES)
                if status == "published":
                    if not self._song_licensed(conn, song_id, now):
                        raise ApiError(409, "license_required", "这首歌没有生效中的授权，不能上架")
                    values["published_at"] = now
                values["status"] = status
                action = {"published": "song.publish", "draft": "song.unpublish", "archived": "song.archive"}[status]
            if not values:
                raise ApiError(400, "invalid_request", "没有要修改的内容")
            assignments = ", ".join(f"{name} = ?" for name in values)  # names come from _song_values, not the request
            conn.execute(f"UPDATE songs SET {assignments}, updated_at = ? WHERE id = ?", (*values.values(), now, song_id))
            self._audit(conn, auth.user["id"], action, song_id, now, values.get("title", row["title"]))
            return self._song_view(conn, self._song(conn, song_id), now, detail=True)

    def admin_song_delete(self, auth: Auth, song_id: int) -> None:
        self._require_admin(auth)
        now = self.clock()
        with self.db.tx() as conn:
            row = self._song(conn, song_id)
            if row["status"] == "published":
                raise ApiError(409, "song_published", "这首歌正在上架，请先下架再删除")
            conn.execute("DELETE FROM songs WHERE id = ?", (song_id,))  # its licenses and charts go with it (cascade)
            self._audit(conn, auth.user["id"], "song.delete", song_id, now, row["title"])

    @staticmethod
    def _license_values(body: dict) -> dict:
        values = {}
        if "provider" in body:
            values["provider"] = validation.text(body["provider"], "授权方", 120, required=True)
        if "licenseType" in body:
            values["license_type"] = validation.text(body["licenseType"], "授权类型", 80)
        if "startsAt" in body:
            values["starts_at"] = validation.when(body["startsAt"], "开始日期")
        if "expiresAt" in body:
            values["expires_at"] = validation.when(body["expiresAt"], "到期日期", end_of_day=True)
        if "status" in body:
            values["status"] = validation.choice(body["status"], "授权状态", ("active", "revoked"))
        if "note" in body:
            values["note"] = validation.text(body["note"], "备注", 500)
        return values

    @staticmethod
    def _check_period(starts_at, expires_at) -> None:
        if starts_at is not None and expires_at is not None and expires_at <= starts_at:
            raise ApiError(400, "invalid_request", "到期日期不能早于开始日期")

    def _keep_covered(self, conn, song_id: int, now: float, was_covered: bool) -> None:
        """Called after a license was changed or removed, inside the same transaction: raising here undoes the change.
        Only a change that takes the cover away is refused; a song whose license had already lapsed can still be edited."""
        if (was_covered and self._song(conn, song_id)["status"] == "published"
                and not self._song_licensed(conn, song_id, now)):
            raise ApiError(409, "song_published", "这首歌正在上架，这样改会让它失去生效中的授权；请先下架，或先补一条新的授权")

    def admin_license_create(self, auth: Auth, song_id: int, body: dict) -> dict:
        self._require_admin(auth)
        values = self._license_values(body)
        if "provider" not in values:
            raise ApiError(400, "invalid_request", "请填写授权方")
        self._check_period(values.get("starts_at"), values.get("expires_at"))
        now = self.clock()
        with self.db.tx() as conn:
            self._song(conn, song_id)
            license_id = conn.execute(
                "INSERT INTO licenses (song_id, provider, license_type, starts_at, expires_at, status, note, created_at, updated_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (song_id, values["provider"], values.get("license_type", ""), values.get("starts_at"),
                 values.get("expires_at"), values.get("status", "active"), values.get("note", ""), now, now)).lastrowid
            self._audit(conn, auth.user["id"], "license.create", song_id, now, values["provider"])
            return self._license_view(conn.execute("SELECT * FROM licenses WHERE id = ?", (license_id,)).fetchone(), now)

    def _license(self, conn, license_id: int):
        row = conn.execute("SELECT * FROM licenses WHERE id = ?", (license_id,)).fetchone()
        if row is None:
            raise ApiError(404, "license_not_found", "没有这条授权")
        return row

    def admin_license_update(self, auth: Auth, license_id: int, body: dict) -> dict:
        self._require_admin(auth)
        values = self._license_values(body)
        if not values:
            raise ApiError(400, "invalid_request", "没有要修改的内容")
        now = self.clock()
        with self.db.tx() as conn:
            row = self._license(conn, license_id)
            self._check_period(values.get("starts_at", row["starts_at"]), values.get("expires_at", row["expires_at"]))
            covered = self._song_licensed(conn, row["song_id"], now)
            assignments = ", ".join(f"{name} = ?" for name in values)  # names come from _license_values
            conn.execute(f"UPDATE licenses SET {assignments}, updated_at = ? WHERE id = ?",
                         (*values.values(), now, license_id))
            self._keep_covered(conn, row["song_id"], now, covered)
            action = "license.revoke" if values.get("status") == "revoked" and row["status"] != "revoked" else "license.update"
            self._audit(conn, auth.user["id"], action, row["song_id"], now, values.get("provider", row["provider"]))
            return self._license_view(self._license(conn, license_id), now)

    def admin_license_delete(self, auth: Auth, license_id: int) -> None:
        self._require_admin(auth)
        now = self.clock()
        with self.db.tx() as conn:
            row = self._license(conn, license_id)
            covered = self._song_licensed(conn, row["song_id"], now)
            conn.execute("DELETE FROM licenses WHERE id = ?", (license_id,))
            self._keep_covered(conn, row["song_id"], now, covered)
            self._audit(conn, auth.user["id"], "license.delete", row["song_id"], now, row["provider"])

    def _chart(self, conn, chart_id: int):
        row = conn.execute("SELECT * FROM charts WHERE id = ?", (chart_id,)).fetchone()
        if row is None:
            raise ApiError(404, "chart_not_found", "没有这个谱面版本")
        return row

    def admin_chart_create(self, auth: Auth, song_id: int, body: dict) -> dict:
        """Adds the next version as a draft. `data` is kept as it was sent; its note count is used when none is given."""
        self._require_admin(auth)
        difficulty = validation.choice(body.get("difficulty") or "normal", "难度", DIFFICULTIES)
        data = body.get("data")
        text = None
        counted = None
        if data is not None:
            if not isinstance(data, (dict, list)):
                raise ApiError(400, "invalid_request", "谱面文件需要是 JSON 对象或数组")
            text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            if len(text.encode("utf-8")) > CHART_BYTES:
                raise ApiError(413, "data_too_large", "谱面文件太大，无法保存")
            notes = data.get("notes") if isinstance(data, dict) else data
            counted = len(notes) if isinstance(notes, list) else None
        note_count = validation.integer(body.get("noteCount"), "音符数", 0, 100000)
        if note_count is None:
            note_count = counted or 0
        duration_ms = validation.integer(body.get("durationMs"), "时长", 0, 3600000) or 0
        now = self.clock()
        with self.db.tx() as conn:
            self._song(conn, song_id)
            version = conn.execute("SELECT COALESCE(MAX(version), 0) + 1 FROM charts WHERE song_id = ?",
                                   (song_id,)).fetchone()[0]
            chart_id = conn.execute(
                "INSERT INTO charts (song_id, version, difficulty, note_count, duration_ms, status, data, created_at)"
                " VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)",
                (song_id, version, difficulty, note_count, duration_ms, text, now)).lastrowid
            self._audit(conn, auth.user["id"], "chart.create", song_id, now, f"v{version}")
            return self._chart_view(self._chart(conn, chart_id))

    def admin_chart(self, auth: Auth, chart_id: int) -> dict:
        self._require_admin(auth)
        with self.db.tx(write=False) as conn:
            row = self._chart(conn, chart_id)
        return {**self._chart_view(row), "data": None if row["data"] is None else json.loads(row["data"])}

    def admin_chart_update(self, auth: Auth, chart_id: int, body: dict) -> dict:
        """Publishing a version retires the one that was current for the same difficulty: rolling back is publishing
        the older version again. A chart can be made current before its song goes on the shelf."""
        self._require_admin(auth)
        status = validation.choice(body.get("status"), "状态", SONG_STATUSES)
        now = self.clock()
        with self.db.tx() as conn:
            row = self._chart(conn, chart_id)
            if status != row["status"]:
                if status == "published":
                    conn.execute("UPDATE charts SET status = 'archived' WHERE song_id = ? AND difficulty = ?"
                                 " AND status = 'published'", (row["song_id"], row["difficulty"]))
                    conn.execute("UPDATE charts SET status = 'published', published_at = ? WHERE id = ?", (now, chart_id))
                else:
                    conn.execute("UPDATE charts SET status = ? WHERE id = ?", (status, chart_id))
                action = {"published": "chart.publish", "draft": "chart.unpublish", "archived": "chart.archive"}[status]
                self._audit(conn, auth.user["id"], action, row["song_id"], now, f"v{row['version']}")
            return self._chart_view(self._chart(conn, chart_id))

    def admin_chart_delete(self, auth: Auth, chart_id: int) -> None:
        self._require_admin(auth)
        now = self.clock()
        with self.db.tx() as conn:
            row = self._chart(conn, chart_id)
            if row["status"] == "published":
                raise ApiError(409, "chart_published", "这个版本正在使用，请先发布别的版本或转为草稿再删除")
            conn.execute("DELETE FROM charts WHERE id = ?", (chart_id,))
            self._audit(conn, auth.user["id"], "chart.delete", row["song_id"], now, f"v{row['version']}")

    def admin_overview(self, auth: Auth) -> dict:
        """Counts for the first screen, and the two lists that need someone to act: licenses about to end and
        published songs that are no longer covered."""
        self._require_admin(auth)
        now = self.clock()
        week, soon = now - 7 * 86400, now + LICENSE_WARNING_DAYS * 86400
        in_effect = "l.status = 'active' AND (l.starts_at IS NULL OR l.starts_at <= ?) AND (l.expires_at IS NULL OR l.expires_at > ?)"
        with self.db.tx(write=False) as conn:
            users = conn.execute("SELECT COUNT(*), SUM(status = 'active'), SUM(status = 'disabled'), SUM(created_at > ?),"
                                 " SUM(last_login_at > ?) FROM users", (week, week)).fetchone()
            songs = conn.execute("SELECT COUNT(*), SUM(status = 'draft'), SUM(status = 'published'),"
                                 " SUM(status = 'archived') FROM songs").fetchone()
            charts = conn.execute("SELECT COUNT(*), SUM(status = 'published') FROM charts").fetchone()
            licenses = conn.execute(
                f"SELECT SUM({in_effect}), SUM({in_effect} AND l.expires_at <= ?),"
                " SUM(l.status = 'active' AND l.expires_at IS NOT NULL AND l.expires_at <= ?) FROM licenses l",
                (now, now, now, now, soon, now)).fetchone()
            expiring = conn.execute(
                f"SELECT s.id, s.title, s.status, l.provider, l.expires_at FROM licenses l JOIN songs s ON s.id = l.song_id"
                f" WHERE {in_effect} AND l.expires_at <= ? ORDER BY l.expires_at LIMIT 20", (now, now, soon)).fetchall()
            uncovered = conn.execute(
                f"SELECT s.id, s.title FROM songs s WHERE s.status = 'published' AND NOT EXISTS"
                f" (SELECT 1 FROM licenses l WHERE l.song_id = s.id AND {in_effect}) ORDER BY s.id LIMIT 20",
                (now, now)).fetchall()
            live = conn.execute(
                f"SELECT COUNT(*) FROM songs s WHERE s.status = 'published' AND EXISTS"
                f" (SELECT 1 FROM licenses l WHERE l.song_id = s.id AND {in_effect})", (now, now)).fetchone()[0]
            audit = conn.execute("SELECT COUNT(*) FROM audit_log WHERE created_at > ?", (week,)).fetchone()[0]
        return {
            "users": {"total": users[0], "active": users[1] or 0, "disabled": users[2] or 0,
                      "new7d": users[3] or 0, "loggedIn7d": users[4] or 0},
            "songs": {"total": songs[0], "draft": songs[1] or 0, "published": songs[2] or 0, "archived": songs[3] or 0,
                      "live": live},
            "charts": {"total": charts[0], "published": charts[1] or 0},
            "licenses": {"inEffect": licenses[0] or 0, "expiring": licenses[1] or 0, "expired": licenses[2] or 0,
                         "warningDays": LICENSE_WARNING_DAYS},
            "audit7d": audit,
            "expiring": [{"songId": row[0], "title": row[1], "songStatus": row[2], "provider": row[3],
                          "expiresAt": _iso(row[4])} for row in expiring],
            "uncovered": [{"songId": row[0], "title": row[1]} for row in uncovered],
        }
