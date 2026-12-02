"""The HTTP surface (CORS, size limit, headers, error shape) and the settings that refuse to start."""
import pytest
from conftest import ALICE

from account_service.config import ConfigError, load_settings

PAGE = "http://127.0.0.1:8765"


def error(response):
    return response.json()["error"]["code"]


def settings(tmp_path, **values):
    return load_settings({"ACCOUNT_DB_PATH": str(tmp_path / "a.sqlite3"), **values}, env_file=None)


# ---- CORS -------------------------------------------------------------------------------------------------------

def test_the_app_page_may_call_the_api_and_other_sites_may_not(env):
    allowed = env.client.post("/api/auth/code", json={"phone": ALICE}, headers={"Origin": PAGE})
    assert allowed.headers["access-control-allow-origin"] == PAGE
    assert "access-control-allow-credentials" not in allowed.headers
    other = env.client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in other.headers

    preflight = env.client.options("/api/account/data", headers={
        "Origin": PAGE, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type"})
    assert preflight.status_code == 200 and preflight.headers["access-control-allow-origin"] == PAGE
    assert "authorization" in preflight.headers["access-control-allow-headers"].lower()
    refused = env.client.options("/api/account/data", headers={
        "Origin": "https://evil.example", "Access-Control-Request-Method": "PUT"})
    assert refused.status_code == 400 and "access-control-allow-origin" not in refused.headers


def test_errors_are_readable_by_the_page(env):
    for response in (env.client.get("/api/account", headers={"Origin": PAGE}),
                     env.client.post("/api/auth/code", json={"phone": "x"}, headers={"Origin": PAGE})):
        assert response.status_code in (400, 401)
        assert response.headers["access-control-allow-origin"] == PAGE and "message" in response.json()["error"]


def test_development_answers_only_to_this_machines_name(env, make_env):
    for host in ("evil.example", "evil.example:8767", "127.0.0.1.evil.example", "", "[bad"):
        refused = env.client.post("/api/auth/code", json={"phone": ALICE}, headers={"Host": host})
        assert refused.status_code == 403 and error(refused) == "forbidden_host", host
    assert env.outbox.sent == []
    for host in ("127.0.0.1:8767", "localhost:8767", "localhost", "[::1]:8767"):
        assert env.client.get("/api/health", headers={"Host": host}).status_code == 200, host
    assert env.client.get("/admin/", headers={"Host": "evil.example"}).status_code == 403

    behind_proxy = make_env(env="production", sms_mode="console")  # there the reverse proxy decides which names are served
    assert behind_proxy.client.get("/api/health", headers={"Host": "account.example.com"}).status_code == 200


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", None])
def test_only_json_bodies_are_read(env, content_type):
    # Browsers send these types across origins without asking first; JSON always goes through the CORS check.
    headers = {"Content-Type": content_type} if content_type else {}
    response = env.client.post("/api/auth/code", content=b'{"phone":"13811110001"}', headers=headers)
    assert response.status_code == 400 and env.outbox.sent == []


# ---- request shape ----------------------------------------------------------------------------------------------

def test_oversized_bodies_are_refused_before_they_are_read(env):
    big = env.client.post("/api/auth/code", content=b'{"phone":"' + b"1" * (1024 * 1024) + b'"}',
                          headers={"Content-Type": "application/json", "Origin": PAGE})
    assert big.status_code == 413 and error(big) == "body_too_large"
    assert big.headers["access-control-allow-origin"] == PAGE

    def chunks():  # no Content-Length: the size is only known as it arrives
        yield b'{"phone":"'
        for _ in range(300):
            yield b"1" * 4096
        yield b'"}'

    streamed = env.client.post("/api/auth/code", content=chunks(), headers={"Content-Type": "application/json"})
    assert streamed.status_code == 413 and error(streamed) == "body_too_large"
    assert env.outbox.sent == []


@pytest.mark.parametrize("kwargs", [
    {"content": b"{not json", "headers": {"Content-Type": "application/json"}},
    {"json": {"phone": ALICE, "extra": 1}},
    {"json": {}},
    {"json": [ALICE]},
    {"json": {"phone": 13811110001}},
    {"json": {"phone": "1" * 64}},
])
def test_malformed_requests_get_a_plain_400(env, kwargs):
    response = env.client.post("/api/auth/code", **kwargs)
    assert response.status_code == 400 and error(response) == "invalid_request"
    assert set(response.json()) == {"error"}  # no echo of the input, no framework detail


def test_unknown_addresses_and_methods_answer_in_the_same_shape(env):
    assert error(env.client.get("/api/nope")) == "not_found"
    assert error(env.client.get("/api/auth/login")) == "method_not_allowed"
    assert env.client.get("/docs").status_code == 404 and env.client.get("/openapi.json").status_code == 404


def test_an_unexpected_failure_is_a_plain_500_without_details(env, monkeypatch):
    def broken(*_args, **_kwargs):
        raise RuntimeError("secret detail: /srv/accounts.sqlite3")

    monkeypatch.setattr(env.service, "send_login_code", broken)
    response = env.client.post("/api/auth/code", json={"phone": ALICE}, headers={"Origin": PAGE})
    assert response.status_code == 500 and error(response) == "server_error"
    assert "secret detail" not in response.text and response.headers["access-control-allow-origin"] == PAGE


def test_response_headers(env):
    api = env.client.get("/api/config")
    assert api.headers["cache-control"] == "no-store" and api.headers["x-content-type-options"] == "nosniff"
    assert api.json()["smsMode"] == "demo"
    admin = env.client.get("/admin/")
    assert admin.status_code == 200 and "text/html" in admin.headers["content-type"]
    assert "default-src 'self'" in admin.headers["content-security-policy"] and admin.headers["x-frame-options"] == "DENY"
    assert "access-control-allow-origin" not in env.client.get("/admin/", headers={"Origin": "https://evil.example"}).headers


def test_client_address_comes_from_the_proxy_only_when_trusted(make_env):
    direct = make_env()
    for index in range(20):  # the header is ignored: all twenty count against the real peer
        assert direct.client.post("/api/auth/code", json={"phone": f"139000000{index:02d}"},
                                  headers={"X-Real-IP": f"198.51.100.{index}"}).status_code == 200
    assert direct.client.post("/api/auth/code", json={"phone": "13900000099"},
                              headers={"X-Real-IP": "198.51.100.99"}).status_code == 429

    proxied = make_env(trust_proxy=True, environ={"ACCOUNT_DB_PATH": str(direct.settings.db_path) + ".proxied"})
    for index in range(25):  # each visitor has its own allowance
        assert proxied.client.post("/api/auth/code", json={"phone": f"137000000{index:02d}"},
                                   headers={"X-Real-IP": f"198.51.100.{index}"}).status_code == 200


# ---- settings ---------------------------------------------------------------------------------------------------

def test_defaults_are_local_and_demo(tmp_path):
    loaded = settings(tmp_path)
    assert (loaded.env, loaded.host, loaded.port, loaded.sms_mode) == ("development", "127.0.0.1", 8767, "demo")
    assert loaded.allowed_origins == ("http://127.0.0.1:8765", "http://localhost:8765")
    assert len(loaded.secret) >= 32 and settings(tmp_path).secret == loaded.secret  # generated once, then reused
    assert loaded.admin_phones == frozenset() and loaded.trust_proxy is False


SECRET = "s" * 40


@pytest.mark.parametrize("values, hint", [
    ({"ACCOUNT_ENV": "production", "ACCOUNT_SECRET": SECRET}, "演示模式"),                                # demo may not go live
    ({"ACCOUNT_ENV": "production", "ACCOUNT_SMS_MODE": "console"}, "ACCOUNT_SECRET"),                    # no generated secret in production
    ({"ACCOUNT_ENV": "production", "ACCOUNT_SMS_MODE": "console", "ACCOUNT_SECRET": "short"}, "32"),
    ({"ACCOUNT_ENV": "production", "ACCOUNT_SMS_MODE": "console", "ACCOUNT_SECRET": SECRET,
      "ACCOUNT_ALLOWED_ORIGINS": "http://app.example.com"}, "https"),
    ({"ACCOUNT_HOST": "0.0.0.0"}, "回环"),                                                               # development stays on this machine
    ({"ACCOUNT_ENV": "staging"}, "ACCOUNT_ENV"),
    ({"ACCOUNT_SMS_MODE": "twilio"}, "ACCOUNT_SMS_MODE"),                                                # unknown channel
    ({"ACCOUNT_SMS_MODE": "aliyun"}, "ALIYUN_"),                                                         # aliyun needs its four settings
    ({"ACCOUNT_ADMIN_PHONES": "13800000000,12345"}, "12345"),
    ({"ACCOUNT_ALLOWED_ORIGINS": "*"}, "来源"),
    ({"ACCOUNT_ALLOWED_ORIGINS": "https://app.example.com/path"}, "来源"),
    ({"ACCOUNT_PORT": "abc"}, "整数"),
])
def test_unsafe_or_broken_settings_refuse_to_start(tmp_path, values, hint):
    with pytest.raises(ConfigError, match=hint):
        settings(tmp_path, **values)


def test_a_production_configuration_that_is_accepted(tmp_path):
    loaded = settings(tmp_path, ACCOUNT_ENV="production", ACCOUNT_SMS_MODE="console", ACCOUNT_SECRET=SECRET,
                      ACCOUNT_ALLOWED_ORIGINS="https://app.example.com, http://127.0.0.1:38765/", ACCOUNT_TRUST_PROXY="1",
                      ACCOUNT_ADMIN_PHONES="13800000000, 13900000000")
    assert loaded.production and loaded.trust_proxy
    assert loaded.allowed_origins == ("https://app.example.com", "http://127.0.0.1:38765")
    assert loaded.admin_phones == frozenset({"13800000000", "13900000000"})


def test_env_file_is_read_and_the_environment_wins(tmp_path):
    env_file = tmp_path / ".env.local"
    env_file.write_text("# comment\nACCOUNT_PORT=9001\nACCOUNT_ADMIN_PHONES='13800000000'\n", encoding="utf-8")
    base = {"ACCOUNT_DB_PATH": str(tmp_path / "a.sqlite3")}
    assert load_settings(base, env_file=env_file).port == 9001
    assert load_settings(base, env_file=env_file).admin_phones == frozenset({"13800000000"})
    assert load_settings({**base, "ACCOUNT_PORT": "9002"}, env_file=env_file).port == 9002
