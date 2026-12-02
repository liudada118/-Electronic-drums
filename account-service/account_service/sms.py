"""Where verification codes go. Add a real text-message provider here; nothing else needs to change."""
from __future__ import annotations

import hashlib
import hmac
import json
import sys
import uuid
from datetime import datetime, timezone
from typing import Protocol
from urllib.parse import quote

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


class AliyunSmsSender:
    """阿里云短信：通过 HTTP API 发送短信验证码。签名、模板、AccessKey 由配置提供。"""

    def __init__(self, access_key_id: str, access_key_secret: str, sign_name: str, template_code: str):
        self.access_key_id = access_key_id
        self.access_key_secret = access_key_secret
        self.sign_name = sign_name
        self.template_code = template_code

    def send(self, phone: str, code: str, purpose: str, minutes: int) -> None:
        # 阿里云短信 API 文档：https://help.aliyun.com/document_detail/419273.html
        # 通过 urllib（Python 标准库）构造签名请求，不引入第三方 SDK
        import urllib.request

        params = {
            "PhoneNumbers": phone,
            "SignName": self.sign_name,
            "TemplateCode": self.template_code,
            "TemplateParam": json.dumps({"code": code}, ensure_ascii=False),
            "Action": "SendSms",
            "Version": "2017-05-25",
            "AccessKeyId": self.access_key_id,
            "Format": "JSON",
            "SignatureMethod": "HMAC-SHA1",
            "SignatureVersion": "1.0",
            "SignatureNonce": str(uuid.uuid4()),
            "Timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        # 签名：按 Key 排序，拼接 CanonicalizedQueryString，用 AccessKeySecret& 做 HMAC-SHA1
        canonical = "&".join(f"{quote(k, safe='')}={quote(str(params[k]), safe='')}" for k in sorted(params))
        string_to_sign = f"GET&%2F&{quote(canonical, safe='')}"
        signature = hmac.new((self.access_key_secret + "&").encode("utf-8"), string_to_sign.encode("utf-8"),
                             hashlib.sha1).digest()
        import base64
        params["Signature"] = base64.b64encode(signature).decode("ascii")

        url = "https://dysmsapi.aliyuncs.com/?" + "&".join(f"{k}={quote(str(v), safe='')}" for k, v in params.items())
        try:
            with urllib.request.urlopen(url, timeout=10) as response:
                result = json.loads(response.read().decode("utf-8"))
                if result.get("Code") != "OK":
                    raise RuntimeError(f"阿里云短信发送失败：{result.get('Code')} {result.get('Message')}")
                print(f"[验证码·已发送] {mask_phone(phone)} {PURPOSES.get(purpose, purpose)}（{minutes} 分钟内有效）",
                      file=sys.stderr, flush=True)
        except Exception as e:
            # 记录错误但不阻塞启动；让调用方决定如何处理
            print(f"[验证码·发送失败] {mask_phone(phone)} {e}", file=sys.stderr, flush=True)
            raise


def build_sender(settings: Settings) -> SmsSender:
    if settings.sms_mode in ("demo", "console"):
        return ConsoleSender()
    if settings.sms_mode == "aliyun":
        return AliyunSmsSender(
            access_key_id=settings.aliyun_access_key_id,
            access_key_secret=settings.aliyun_access_key_secret,
            sign_name=settings.aliyun_sign_name,
            template_code=settings.aliyun_template_code,
        )
    raise ConfigError(f"没有名为 {settings.sms_mode} 的短信通道")
