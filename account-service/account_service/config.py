"""Settings: real environment variables win over .env.local; unsafe combinations refuse to start."""
from __future__ import annotations

import ipaddress
import os
import re
import secrets
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
PHONE = re.compile(r"1[3-9]\d{9}")
ADMIN_USER = re.compile(r"[A-Za-z0-9_.-]{1,32}")
# What security.hash_password writes: scrypt$N$r$p$salt$digest. A password typed here in clear is refused.
PASSWORD_HASH = re.compile(r"scrypt\$\d{1,9}\$\d{1,3}\$\d{1,3}\$[A-Za-z0-9+/]+={0,2}\$[A-Za-z0-9+/]+={0,2}")
KEYS = (
    "ACCOUNT_ENV", "ACCOUNT_HOST", "ACCOUNT_PORT", "ACCOUNT_DB_PATH", "ACCOUNT_SECRET", "ACCOUNT_SMS_MODE",
    "ACCOUNT_ADMIN_PHONES", "ACCOUNT_ADMIN_USER", "ACCOUNT_ADMIN_PASSWORD_HASH",
    "ACCOUNT_ALLOWED_ORIGINS", "ACCOUNT_TRUST_PROXY", "ACCOUNT_SESSION_DAYS",
    "ALIYUN_ACCESS_KEY_ID", "ALIYUN_ACCESS_KEY_SECRET", "ALIYUN_SIGN_NAME", "ALIYUN_TEMPLATE_CODE",
)
DEFAULT_ORIGINS = ("http://127.0.0.1:8765", "http://localhost:8765")
# demo: the code is logged and also handed back to the page. console: the code is only logged. aliyun: real SMS.
SMS_MODES = ("demo", "console", "aliyun")


class ConfigError(Exception):
    """A setting is missing or would make the service unsafe to run."""


@dataclass(frozen=True)
class Settings:
    env: str = "development"
    host: str = "127.0.0.1"
    port: int = 8767
    db_path: Path = ROOT / "data" / "accounts.sqlite3"
    secret: bytes = b""
    sms_mode: str = "demo"
    admin_phones: frozenset = frozenset()
    admin_user: str = ""
    admin_password_hash: str = ""
    allowed_origins: tuple = DEFAULT_ORIGINS
    trust_proxy: bool = False
    session_days: int = 30
    aliyun_access_key_id: str = ""
    aliyun_access_key_secret: str = ""
    aliyun_sign_name: str = ""
    aliyun_template_code: str = ""

    @property
    def production(self) -> bool:
        return self.env == "production"


def is_loopback(host: str) -> bool:
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host.strip("[]")).is_loopback
    except ValueError:
        return False


def read_env_file(path: Path) -> dict:
    values = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def _origin(text: str, production: bool) -> str:
    parts = urlsplit(text)
    if (parts.scheme not in ("http", "https") or not parts.hostname or parts.path or parts.query or parts.fragment
            or parts.username is not None or parts.password is not None):
        raise ConfigError(f"ACCOUNT_ALLOWED_ORIGINS 里的 {text!r} 不是一个来源，应形如 https://app.example.com")
    if production and parts.scheme != "https" and not is_loopback(parts.hostname):
        raise ConfigError(f"生产环境只接受 https 来源（本机回环地址除外）：{text!r}")
    return text


def _secret(text: str, db_path: Path, production: bool) -> bytes:
    if text:
        if len(text) < 32:
            raise ConfigError("ACCOUNT_SECRET 至少 32 个字符，可用 python -c \"import secrets;print(secrets.token_hex(32))\" 生成")
        return text.encode("utf-8")
    if production:
        raise ConfigError("生产环境必须设置 ACCOUNT_SECRET")
    # Development: keep one next to the database so codes sent before a restart still verify.
    path = db_path.parent / "secret.key"
    if not path.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass  # another process wrote it first
        else:
            with os.fdopen(handle, "w", encoding="ascii") as stream:
                stream.write(secrets.token_hex(32))
    return path.read_text(encoding="ascii").strip().encode("ascii")


def load_settings(environ=None, env_file: Path | None = ROOT / ".env.local") -> Settings:
    environ = os.environ if environ is None else environ
    values = read_env_file(env_file) if env_file else {}
    values.update({key: environ[key] for key in KEYS if key in environ})

    def get(key: str, default: str = "") -> str:
        return (values.get(key) or default).strip()

    env = get("ACCOUNT_ENV", "development")
    if env not in ("development", "production"):
        raise ConfigError("ACCOUNT_ENV 只能是 development 或 production")
    production = env == "production"

    host = get("ACCOUNT_HOST", "127.0.0.1")
    if not production and not is_loopback(host):
        raise ConfigError("开发环境只允许监听本机回环地址；要对外提供服务请设置 ACCOUNT_ENV=production")
    try:
        port = int(get("ACCOUNT_PORT", "8767"))
        session_days = int(get("ACCOUNT_SESSION_DAYS", "30"))
    except ValueError:
        raise ConfigError("ACCOUNT_PORT 和 ACCOUNT_SESSION_DAYS 必须是整数") from None
    if not 0 < port < 65536 or not 1 <= session_days <= 365:
        raise ConfigError("ACCOUNT_PORT 须在 1–65535，ACCOUNT_SESSION_DAYS 须在 1–365")

    sms_mode = get("ACCOUNT_SMS_MODE", "demo")
    if sms_mode not in SMS_MODES:
        raise ConfigError(f"ACCOUNT_SMS_MODE 只能是 {' / '.join(SMS_MODES)}")
    if production and sms_mode == "demo":
        raise ConfigError("生产环境不能使用演示模式：演示模式会把验证码直接返回给页面。内部测试请改用 ACCOUNT_SMS_MODE=console")

    aliyun_access_key_id = get("ALIYUN_ACCESS_KEY_ID")
    aliyun_access_key_secret = get("ALIYUN_ACCESS_KEY_SECRET")
    aliyun_sign_name = get("ALIYUN_SIGN_NAME")
    aliyun_template_code = get("ALIYUN_TEMPLATE_CODE")
    if sms_mode == "aliyun":
        if not all([aliyun_access_key_id, aliyun_access_key_secret, aliyun_sign_name, aliyun_template_code]):
            raise ConfigError("阿里云短信需要配置：ALIYUN_ACCESS_KEY_ID、ALIYUN_ACCESS_KEY_SECRET、ALIYUN_SIGN_NAME、ALIYUN_TEMPLATE_CODE")

    admin_phones = frozenset(part.strip() for part in get("ACCOUNT_ADMIN_PHONES").split(",") if part.strip())
    for phone in admin_phones:
        if not PHONE.fullmatch(phone):
            raise ConfigError(f"ACCOUNT_ADMIN_PHONES 里的 {phone!r} 不是 11 位手机号")

    # The fixed admin account of the console: a user name and the hash of its password, no phone and no text message.
    admin_user = get("ACCOUNT_ADMIN_USER")
    admin_password_hash = get("ACCOUNT_ADMIN_PASSWORD_HASH")
    if bool(admin_user) != bool(admin_password_hash):
        raise ConfigError("ACCOUNT_ADMIN_USER 和 ACCOUNT_ADMIN_PASSWORD_HASH 要么都设置，要么都留空")
    if admin_user:
        if not ADMIN_USER.fullmatch(admin_user):
            raise ConfigError("ACCOUNT_ADMIN_USER 只能用字母、数字和 . _ -，最多 32 个字符")
        if not PASSWORD_HASH.fullmatch(admin_password_hash):
            raise ConfigError("ACCOUNT_ADMIN_PASSWORD_HASH 要填密码的哈希而不是密码本身，生成方法见 README 的「管理后台」")
        if admin_phones:
            raise ConfigError("ACCOUNT_ADMIN_USER 和 ACCOUNT_ADMIN_PHONES 只能用一种：固定账号，或手机号管理员")

    origins = tuple(part.strip().rstrip("/") for part in get("ACCOUNT_ALLOWED_ORIGINS").split(",") if part.strip())
    origins = tuple(_origin(text, production) for text in origins) or DEFAULT_ORIGINS

    db_path = Path(get("ACCOUNT_DB_PATH") or ROOT / "data" / "accounts.sqlite3")
    if not db_path.is_absolute():
        db_path = ROOT / db_path
    return Settings(
        env=env, host=host, port=port, db_path=db_path, secret=_secret(get("ACCOUNT_SECRET"), db_path, production),
        sms_mode=sms_mode, admin_phones=admin_phones, admin_user=admin_user, admin_password_hash=admin_password_hash,
        allowed_origins=origins,
        trust_proxy=get("ACCOUNT_TRUST_PROXY", "0").lower() in ("1", "true", "yes"), session_days=session_days,
        aliyun_access_key_id=aliyun_access_key_id, aliyun_access_key_secret=aliyun_access_key_secret,
        aliyun_sign_name=aliyun_sign_name, aliyun_template_code=aliyun_template_code,
    )
