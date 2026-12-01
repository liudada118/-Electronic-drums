"""A private service per test: temporary database, a clock the test moves, and an outbox instead of text messages."""
import dataclasses
import sys
from pathlib import Path

import pytest
from starlette.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from account_service import security  # noqa: E402
from account_service.api import create_app  # noqa: E402
from account_service.config import load_settings  # noqa: E402

ADMIN = "13800000000"
ALICE = "13811110001"
BOB = "13822220002"
BASE_URL = "http://127.0.0.1:8767"


class Clock:
    def __init__(self):
        self.now = 1_800_000_000.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class Outbox:
    def __init__(self):
        self.sent = []
        self.fail = False

    def send(self, phone, code, purpose, minutes):
        if self.fail:
            raise RuntimeError("provider is down")
        self.sent.append((phone, purpose, code))

    def code(self, phone, purpose="login"):
        return next(code for sent_to, sent_for, code in reversed(self.sent) if sent_to == phone and sent_for == purpose)


class Env:
    def __init__(self, tmp_path, **overrides):
        values = {"ACCOUNT_DB_PATH": str(tmp_path / "accounts.sqlite3"), "ACCOUNT_ADMIN_PHONES": ADMIN}
        values.update(overrides.pop("environ", {}))
        self.settings = dataclasses.replace(load_settings(values, env_file=None), **overrides)
        self.clock = Clock()
        self.outbox = Outbox()
        self.start()

    def start(self, **overrides):
        """(Re)starts the service on the same database, as after a restart with changed settings."""
        self.settings = dataclasses.replace(self.settings, **overrides)
        self.app = create_app(self.settings, clock=self.clock, sender=self.outbox)
        self.service = self.app.state.service
        self.client = TestClient(self.app, base_url=BASE_URL, client=("127.0.0.1", 50000))

    def request_code(self, phone):
        return self.client.post("/api/auth/code", json={"phone": phone})

    def login(self, phone):
        """Signs in (or up) with a fresh code and returns the Authorization header."""
        self.clock.advance(61)  # past the one-code-a-minute rule
        assert self.request_code(phone).status_code == 200
        response = self.client.post("/api/auth/login", json={"phone": phone, "code": self.outbox.code(phone)})
        assert response.status_code == 200, response.text
        return {"Authorization": "Bearer " + response.json()["token"]}

    def account_code(self, headers, purpose, phone):
        self.clock.advance(61)
        assert self.client.post("/api/account/code", json={"purpose": purpose}, headers=headers).status_code == 200
        return self.outbox.code(phone, purpose)

    def user_id(self, headers):
        return self.client.get("/api/account", headers=headers).json()["user"]["id"]


@pytest.fixture(autouse=True)
def cheap_password_hashing(monkeypatch):
    # The real cost (32 MB, three passes) would make every password test take a quarter of a second.
    monkeypatch.setattr(security, "SCRYPT_N", 2 ** 8)
    monkeypatch.setattr(security, "SCRYPT_P", 1)
    monkeypatch.setattr(security, "_dummy", None)


@pytest.fixture
def env(tmp_path):
    return Env(tmp_path)


@pytest.fixture
def make_env(tmp_path):
    return lambda **overrides: Env(tmp_path, **overrides)
