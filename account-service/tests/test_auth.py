"""Verification codes and sessions."""
import sqlite3

from conftest import ADMIN, ALICE, BASE_URL, BOB

from account_service import service as rules


def error(response):
    return response.json()["error"]["code"]


def test_first_code_login_registers_and_the_next_one_signs_in(env):
    assert env.request_code(ALICE).status_code == 200
    first = env.client.post("/api/auth/login", json={"phone": ALICE, "code": env.outbox.code(ALICE)}).json()
    assert first["isNew"] is True
    assert first["user"]["nickname"] == "鼓手0001"
    assert first["user"]["phone"] == "138****0001"
    assert first["user"]["role"] == "user" and first["user"]["hasPassword"] is False
    assert ALICE not in str(first)

    env.clock.advance(61)
    env.request_code(ALICE)
    second = env.client.post("/api/auth/login", json={"phone": ALICE, "code": env.outbox.code(ALICE)}).json()
    assert second["isNew"] is False and second["user"]["id"] == first["user"]["id"]
    assert second["token"] != first["token"]


def test_phone_is_accepted_with_spaces_and_rejected_when_malformed(env):
    assert env.request_code("138 1111 0001").status_code == 200
    assert env.outbox.sent[-1][0] == ALICE
    for bad in ("1381111000", "23811110001", "12811110001", "abc", "", "138111100011"):
        response = env.request_code(bad)
        assert response.status_code == 400 and error(response) == "invalid_phone", bad
    assert len(env.outbox.sent) == 1


def test_a_code_works_once(env):
    env.request_code(ALICE)
    body = {"phone": ALICE, "code": env.outbox.code(ALICE)}
    assert env.client.post("/api/auth/login", json=body).status_code == 200
    again = env.client.post("/api/auth/login", json=body)
    assert again.status_code == 400 and error(again) == "code_invalid"


def test_a_code_expires_after_five_minutes(env):
    env.request_code(ALICE)
    body = {"phone": ALICE, "code": env.outbox.code(ALICE)}
    env.clock.advance(rules.CODE_TTL + 1)
    assert error(env.client.post("/api/auth/login", json=body)) == "code_invalid"


def test_five_wrong_guesses_void_the_code(env):
    env.request_code(ALICE)
    right = env.outbox.code(ALICE)
    wrong = "000000" if right != "000000" else "111111"
    for attempt in range(1, 6):
        response = env.client.post("/api/auth/login", json={"phone": ALICE, "code": wrong})
        assert error(response) == ("code_exhausted" if attempt == 5 else "code_invalid")
    assert error(env.client.post("/api/auth/login", json={"phone": ALICE, "code": right})) == "code_invalid"


def test_only_the_newest_code_works(env):
    env.request_code(ALICE)
    old = env.outbox.code(ALICE)
    env.clock.advance(61)
    env.request_code(ALICE)
    new = env.outbox.code(ALICE)
    if old != new:
        assert error(env.client.post("/api/auth/login", json={"phone": ALICE, "code": old})) == "code_invalid"
    assert env.client.post("/api/auth/login", json={"phone": ALICE, "code": new}).status_code == 200


def test_one_code_a_minute_per_phone(env):
    assert env.request_code(ALICE).status_code == 200
    env.clock.advance(20)
    blocked = env.request_code(ALICE)
    assert blocked.status_code == 429 and error(blocked) == "code_too_frequent"
    assert blocked.json()["error"]["retryAfter"] == 40 and blocked.headers["retry-after"] == "40"
    assert env.request_code(BOB).status_code == 200  # another phone is not held back
    env.clock.advance(41)
    assert env.request_code(ALICE).status_code == 200
    assert len([sent for sent in env.outbox.sent if sent[0] == ALICE]) == 2


def test_ten_codes_a_day_per_phone(env):
    for _ in range(rules.CODE_DAILY_PER_PHONE):
        assert env.request_code(ALICE).status_code == 200
        env.clock.advance(300)  # spread out, so the per-address hourly limit is not what stops it
    blocked = env.request_code(ALICE)
    assert blocked.status_code == 429 and error(blocked) == "code_daily_limit"
    env.clock.advance(86400)
    assert env.request_code(ALICE).status_code == 200


def test_twenty_codes_an_hour_per_address(env):
    for index in range(rules.CODE_HOURLY_PER_IP):
        assert env.request_code(f"139000000{index:02d}").status_code == 200
    blocked = env.request_code("13900000099")
    assert blocked.status_code == 429 and error(blocked) == "code_ip_limit"


def test_too_many_wrong_codes_from_one_address_are_refused(env):
    for _ in range(rules.VERIFY_FAILURES_PER_IP):
        assert error(env.client.post("/api/auth/login", json={"phone": ALICE, "code": "123456"})) == "code_invalid"
    blocked = env.client.post("/api/auth/login", json={"phone": ALICE, "code": "123456"})
    assert blocked.status_code == 429 and error(blocked) == "too_many_attempts"


def test_a_failed_send_does_not_cost_the_user_a_minute(env):
    env.outbox.fail = True
    failed = env.request_code(ALICE)
    assert failed.status_code == 502 and error(failed) == "sms_failed"
    env.outbox.fail = False
    assert env.request_code(ALICE).status_code == 200


def test_demo_code_is_only_shown_to_a_page_on_this_machine(env, make_env):
    assert "demoCode" in env.request_code(ALICE).json()
    env.clock.advance(61)
    proxied = env.client.post("/api/auth/code", json={"phone": ALICE}, headers={"X-Forwarded-For": "203.0.113.9"})
    assert proxied.status_code == 200 and "demoCode" not in proxied.json()

    remote = make_env()
    remote.client = type(remote.client)(remote.app, base_url=BASE_URL, client=("203.0.113.9", 50000))
    assert "demoCode" not in remote.request_code(BOB).json()

    console = make_env(sms_mode="console")
    console.clock.advance(4000)
    answer = console.request_code("13833330003")
    assert answer.status_code == 200 and "demoCode" not in answer.json()


def test_test_login_enters_with_the_phone_alone(env):
    assert env.client.get("/api/config").json()["testLogin"] is True
    first = env.client.post("/api/auth/login/test", json={"phone": ALICE})
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["isNew"] is True and body["user"]["nickname"] == "鼓手0001" and body["user"]["role"] == "user"
    headers = {"Authorization": "Bearer " + body["token"]}
    assert env.client.get("/api/account", headers=headers).json()["user"]["id"] == body["user"]["id"]

    again = env.client.post("/api/auth/login/test", json={"phone": "138 1111 0001"}).json()
    assert again["isNew"] is False and again["user"]["id"] == body["user"]["id"] and again["token"] != body["token"]
    assert env.outbox.sent == []  # no code was asked for or sent
    with sqlite3.connect(env.settings.db_path) as db:
        assert db.execute("SELECT DISTINCT method FROM sessions").fetchall() == [("test",)]

    bad = env.client.post("/api/auth/login/test", json={"phone": "12345"})
    assert bad.status_code == 400 and error(bad) == "invalid_phone"


def test_test_login_refuses_a_disabled_account(env):
    admin = env.login(ADMIN)
    alice_id = env.client.post("/api/auth/login/test", json={"phone": ALICE}).json()["user"]["id"]
    assert env.client.post(f"/api/admin/users/{alice_id}/disable", headers=admin).status_code == 200
    refused = env.client.post("/api/auth/login/test", json={"phone": ALICE})
    assert refused.status_code == 403 and error(refused) == "account_disabled"


def test_test_login_is_only_there_for_a_page_on_this_machine_of_a_local_demo_service(env, make_env):
    def absent(service_env, headers=None):
        answer = service_env.client.post("/api/auth/login/test", json={"phone": BOB}, headers=headers)
        config = service_env.client.get("/api/config", headers=headers).json()
        return answer.status_code == 404 and error(answer) == "not_found" and config["testLogin"] is False

    assert absent(env, {"X-Forwarded-For": "203.0.113.9"})
    assert absent(env, {"X-Real-IP": "203.0.113.9"})

    remote = make_env()
    remote.client = type(remote.client)(remote.app, base_url=BASE_URL, client=("203.0.113.9", 50000))
    assert absent(remote)
    assert absent(make_env(sms_mode="console"))
    assert absent(make_env(env="production", sms_mode="console"))
    # Even a production service forced into demo mode (its configuration refuses that) has no test sign-in.
    assert absent(make_env(env="production"))
    with sqlite3.connect(env.settings.db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM users WHERE phone = ?", (BOB,)).fetchone()[0] == 0


def test_logout_ends_only_that_session(env):
    one, two = env.login(ALICE), env.login(ALICE)
    assert env.client.post("/api/auth/logout", headers=one).status_code == 200
    assert env.client.get("/api/account", headers=one).status_code == 401
    assert env.client.get("/api/account", headers=two).status_code == 200


def test_a_session_lasts_thirty_days(env):
    headers = env.login(ALICE)
    env.clock.advance(30 * 86400 - 60)
    assert env.client.get("/api/account", headers=headers).status_code == 200
    env.clock.advance(120)
    assert env.client.get("/api/account", headers=headers).status_code == 401


def test_requests_without_a_valid_token_are_refused(env):
    for headers in ({}, {"Authorization": "Bearer nope"}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer "}):
        response = env.client.get("/api/account", headers=headers)
        assert response.status_code == 401 and error(response) == "unauthorized"


def test_the_oldest_sessions_are_signed_out_beyond_ten(env):
    sessions = []
    for _ in range(rules.MAX_SESSIONS + 1):
        sessions.append(env.login(ALICE))
        env.clock.advance(9000)  # eleven sign-ins, but never more than ten codes in any one day
    assert env.client.get("/api/account", headers=sessions[0]).status_code == 401
    assert env.client.get("/api/account", headers=sessions[1]).status_code == 200
    assert env.client.get("/api/account", headers=sessions[-1]).status_code == 200


def test_database_holds_no_code_token_or_password_in_clear(env):
    headers = env.login(ALICE)
    token = headers["Authorization"].split()[1]
    code = env.account_code(headers, "password", ALICE)
    assert env.client.put("/api/account/password", headers=headers, json={"newPassword": "drum1234", "code": code}).status_code == 200
    env.clock.advance(61)
    env.request_code(ALICE)
    pending = env.outbox.code(ALICE)
    conn = sqlite3.connect(env.settings.db_path)
    dump = "\n".join(conn.iterdump())
    conn.close()
    assert token not in dump and "drum1234" not in dump
    assert f"'{pending}'" not in dump and f"'{code}'" not in dump
    assert "scrypt$" in dump  # the password is there, hashed
