"""阿里云短信：签名、参数与错误处理。不访问网络：https 请求被替换成假函数。"""
import base64
import hashlib
import hmac
import io
import json
from urllib.parse import parse_qsl, quote, urlsplit

import pytest

from account_service import sms
from account_service.sms import AliyunSmsSender

CONFIG = dict(access_key_id="testid", access_key_secret="testsecret", sign_name="威海矩侨工业科技",
              template_code="SMS_491445190")


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def read(self):
        return self.payload

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def fake_urlopen(monkeypatch, payload):
    seen = {}

    def opener(url, timeout=None):
        seen["url"] = url
        seen["timeout"] = timeout
        return FakeResponse(payload)

    import urllib.request
    monkeypatch.setattr(urllib.request, "urlopen", opener)
    return seen


def params_of(url):
    return dict(parse_qsl(urlsplit(url).query, keep_blank_values=True))


def expected_signature(params):
    """独立按阿里云规则算一遍签名，和被测代码的结果核对。"""
    unsigned = {k: v for k, v in params.items() if k != "Signature"}
    canonical = "&".join(f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(unsigned.items()))
    string_to_sign = f"GET&%2F&{quote(canonical, safe='')}"
    digest = hmac.new(b"testsecret&", string_to_sign.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode("ascii")


def test_send_builds_a_correctly_signed_request(monkeypatch):
    seen = fake_urlopen(monkeypatch, {"Code": "OK", "Message": "OK", "BizId": "b1"})
    AliyunSmsSender(**CONFIG).send("13812345678", "123456", "login", 5)
    url = seen["url"]
    assert url.startswith("https://dysmsapi.aliyuncs.com/?")
    assert seen["timeout"] == 10
    params = params_of(url)
    assert params["PhoneNumbers"] == "13812345678"
    assert params["SignName"] == "威海矩侨工业科技"
    assert params["TemplateCode"] == "SMS_491445190"
    assert json.loads(params["TemplateParam"]) == {"code": "123456"}
    assert params["Action"] == "SendSms" and params["Version"] == "2017-05-25"
    assert params["AccessKeyId"] == "testid"
    assert params["SignatureMethod"] == "HMAC-SHA1" and params["SignatureVersion"] == "1.0"
    assert params["Format"] == "JSON"
    assert len(params["SignatureNonce"]) == 36
    assert params["Timestamp"].endswith("Z") and "T" in params["Timestamp"]
    assert params["Signature"] == expected_signature(params)


def test_upstream_error_is_raised_with_aliyun_code(monkeypatch):
    fake_urlopen(monkeypatch, {"Code": "isv.BUSINESS_LIMIT_CONTROL", "Message": "触发号码天级流控Permits:40"})
    with pytest.raises(RuntimeError) as caught:
        AliyunSmsSender(**CONFIG).send("13812345678", "123456", "login", 5)
    text = str(caught.value)
    assert "isv.BUSINESS_LIMIT_CONTROL" in text


def test_network_failure_is_raised_and_the_phone_is_masked_in_the_log(monkeypatch, capsys):
    import urllib.request

    def opener(url, timeout=None):
        raise OSError("connection refused")

    monkeypatch.setattr(urllib.request, "urlopen", opener)
    with pytest.raises(OSError):
        AliyunSmsSender(**CONFIG).send("13812345678", "123456", "login", 5)
    err = capsys.readouterr().err
    assert "138****5678" in err and "13812345678" not in err


def test_success_is_logged_without_the_code(monkeypatch, capsys):
    fake_urlopen(monkeypatch, {"Code": "OK"})
    AliyunSmsSender(**CONFIG).send("13812345678", "654321", "login", 5)
    err = capsys.readouterr().err
    assert "138****5678" in err and "654321" not in err


def test_build_sender_picks_aliyun_only_when_fully_configured():
    from account_service.config import ConfigError, Settings

    full = Settings(sms_mode="aliyun", aliyun_access_key_id="a", aliyun_access_key_secret="b",
                    aliyun_sign_name="s", aliyun_template_code="t")
    assert isinstance(sms.build_sender(full), AliyunSmsSender)
    assert isinstance(sms.build_sender(Settings(sms_mode="console")), sms.ConsoleSender)
    with pytest.raises(ConfigError):
        sms.build_sender(Settings(sms_mode="unknown"))


def test_config_requires_every_aliyun_value(tmp_path):
    from account_service.config import ConfigError, load_settings

    base = {"ACCOUNT_ENV": "development", "ACCOUNT_DB_PATH": str(tmp_path / "db.sqlite3")}
    with pytest.raises(ConfigError) as caught:
        load_settings({**base, "ACCOUNT_SMS_MODE": "aliyun"}, env_file=None)
    assert "ALIYUN_" in str(caught.value)
    settings = load_settings({**base, "ACCOUNT_SMS_MODE": "aliyun", "ALIYUN_ACCESS_KEY_ID": "a",
                              "ALIYUN_ACCESS_KEY_SECRET": "b", "ALIYUN_SIGN_NAME": "s",
                              "ALIYUN_TEMPLATE_CODE": "t"}, env_file=None)
    assert settings.sms_mode == "aliyun" and settings.aliyun_sign_name == "s"
