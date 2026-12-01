"""Where verification codes go. Add a real text-message provider here; nothing else needs to change."""
from __future__ import annotations

import sys
from typing import Protocol

from .config import ConfigError, Settings
from .security import mask_phone

PURPOSES = {"login": "登录", "password": "设置密码", "delete": "注销账号"}


class SmsSender(Protocol):
    def send(self, phone: str, code: str, purpose: str, minutes: int) -> None:
        """Delivers `code` to `phone`; raises when it could not be handed to the provider."""


class ConsoleSender:
    """No text message is sent: the code is written to the service log (demo and internal testing only)."""

    def __init__(self, stream=None):
        self.stream = stream

    def send(self, phone: str, code: str, purpose: str, minutes: int) -> None:
        print(f"[验证码·未发短信] {mask_phone(phone)} {PURPOSES.get(purpose, purpose)}：{code}（{minutes} 分钟内有效）",
              file=self.stream or sys.stderr, flush=True)


def build_sender(settings: Settings) -> SmsSender:
    if settings.sms_mode in ("demo", "console"):
        return ConsoleSender()
    raise ConfigError(f"没有名为 {settings.sms_mode} 的短信通道")
