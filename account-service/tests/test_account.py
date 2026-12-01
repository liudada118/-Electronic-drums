"""Nickname, optional password, practice data and account deletion."""
import sqlite3

import pytest
from conftest import ALICE, BOB

from account_service import service as rules


def error(response):
    return response.json()["error"]["code"]


def set_password(env, headers, phone, password="drum1234"):
    code = env.account_code(headers, "password", phone)
    response = env.client.put("/api/account/password", headers=headers, json={"newPassword": password, "code": code})
    assert response.status_code == 200, response.text
    return response


def password_login(env, phone, password):
    return env.client.post("/api/auth/login/password", json={"phone": phone, "password": password})


ENTRY = {"id": "mhzk3a1b", "itemId": "full-funkorama", "title": "Funkorama", "cover": "city", "lesson": None, "bpm": 101,
         "difficulty": "easy", "speed": 1, "score": 87, "duration": 199.6, "date": "2026-11-29T08:00:00.000Z"}
RECORDING = {"notes": [{"pad": "snare", "velocity": 0.7, "time": 0.5}, {"pad": "kick", "velocity": 1, "time": 1}], "duration": 2.5}


# ---- nickname ---------------------------------------------------------------------------------------------------

def test_nickname_can_be_changed_and_is_cleaned_up(env):
    headers = env.login(ALICE)
    changed = env.client.patch("/api/account", headers=headers, json={"nickname": "  小鼓手  Leo "})
    assert changed.status_code == 200 and changed.json()["user"]["nickname"] == "小鼓手 Leo"
    assert env.client.get("/api/account", headers=headers).json()["user"]["nickname"] == "小鼓手 Leo"


@pytest.mark.parametrize("bad", ["", "   ", "x" * 21, "a\u0000b", "a\u202eb", "line\nbreak\u0007"])
def test_bad_nicknames_are_rejected(env, bad):
    headers = env.login(ALICE)
    response = env.client.patch("/api/account", headers=headers, json={"nickname": bad})
    assert response.status_code == 400 and error(response) == "invalid_nickname"


def test_markup_and_emoji_in_a_nickname_are_stored_as_text(env):
    headers = env.login(ALICE)
    family = "👨\u200d👩\u200d👧"  # the joiner inside a family emoji is allowed
    for name in ("<img src=x>", "🥁鼓手", family):
        assert env.client.patch("/api/account", headers=headers, json={"nickname": name}).json()["user"]["nickname"] == name


# ---- password ---------------------------------------------------------------------------------------------------

def test_password_is_optional_and_set_with_a_code(env):
    headers = env.login(ALICE)
    assert password_login(env, ALICE, "drum1234").status_code == 401  # no password yet
    naked = env.client.put("/api/account/password", headers=headers, json={"newPassword": "drum1234"})
    assert naked.status_code == 400 and error(naked) == "verification_required"
    assert set_password(env, headers, ALICE).json()["user"]["hasPassword"] is True
    signed = password_login(env, ALICE, "drum1234")
    assert signed.status_code == 200 and signed.json()["user"]["phone"] == "138****0001"
    assert env.client.get("/api/account", headers={"Authorization": "Bearer " + signed.json()["token"]}).status_code == 200


def test_a_login_code_cannot_set_a_password(env):
    headers = env.login(ALICE)
    env.clock.advance(61)
    env.request_code(ALICE)
    response = env.client.put("/api/account/password", headers=headers,
                              json={"newPassword": "drum1234", "code": env.outbox.code(ALICE)})
    assert response.status_code == 400 and error(response) == "code_invalid"
    assert env.client.get("/api/account", headers=headers).json()["user"]["hasPassword"] is False


@pytest.mark.parametrize("weak", ["short1a", "12345678", "abcdefgh", "with space1", "x1" * 33, "pw13811110001"])
def test_weak_passwords_are_rejected(env, weak):
    headers = env.login(ALICE)
    code = env.account_code(headers, "password", ALICE)
    response = env.client.put("/api/account/password", headers=headers, json={"newPassword": weak, "code": code})
    assert response.status_code == 400 and error(response) == "weak_password"
    # The code was not spent on a password that was never acceptable.
    assert env.client.put("/api/account/password", headers=headers, json={"newPassword": "drum1234", "code": code}).status_code == 200


def test_wrong_password_and_unknown_phone_get_the_same_answer(env):
    set_password(env, env.login(ALICE), ALICE)
    wrong = password_login(env, ALICE, "drum9999")
    unknown = password_login(env, BOB, "drum1234")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert error(wrong) == "invalid_credentials"


def test_five_wrong_passwords_lock_password_login_but_not_code_login(env):
    set_password(env, env.login(ALICE), ALICE)
    for _ in range(rules.PASSWORD_FAILURES_PER_PHONE):
        assert password_login(env, ALICE, "wrong000").status_code == 401
    locked = password_login(env, ALICE, "drum1234")
    assert locked.status_code == 429 and error(locked) == "password_locked"
    assert env.client.get("/api/account", headers=env.login(ALICE)).status_code == 200  # the code path still works
    env.clock.advance(15 * 60 + 1)
    assert password_login(env, ALICE, "drum1234").status_code == 200


def test_changing_the_password_needs_the_current_one_and_signs_out_other_devices(env):
    here, elsewhere = env.login(ALICE), env.login(ALICE)
    set_password(env, here, ALICE)
    assert env.client.get("/api/account", headers=elsewhere).status_code == 401  # setting it already signed the other out
    elsewhere = env.login(ALICE)

    refused = env.client.put("/api/account/password", headers=here, json={"newPassword": "beat5678", "currentPassword": "nope0000"})
    assert refused.status_code == 403 and error(refused) == "wrong_password"
    changed = env.client.put("/api/account/password", headers=here, json={"newPassword": "beat5678", "currentPassword": "drum1234"})
    assert changed.status_code == 200
    assert env.client.get("/api/account", headers=here).status_code == 200
    assert env.client.get("/api/account", headers=elsewhere).status_code == 401
    assert password_login(env, ALICE, "drum1234").status_code == 401
    assert password_login(env, ALICE, "beat5678").status_code == 200


def test_a_forgotten_password_is_replaced_with_a_code(env):
    headers = env.login(ALICE)
    set_password(env, headers, ALICE, "drum1234")
    set_password(env, headers, ALICE, "beat5678")
    assert password_login(env, ALICE, "beat5678").status_code == 200
    assert password_login(env, ALICE, "drum1234").status_code == 401


# ---- practice data ----------------------------------------------------------------------------------------------

def test_a_new_account_starts_empty(env):
    assert env.client.get("/api/account/data", headers=env.login(ALICE)).json() == {
        "favorites": [], "history": [], "recording": None, "updatedAt": None}


def test_practice_data_round_trips_and_fields_are_saved_independently(env):
    headers = env.login(ALICE)
    assert env.client.put("/api/account/data", headers=headers, json={"favorites": ["song-a", "song-b", "song-a"]}).status_code == 200
    assert env.client.put("/api/account/data", headers=headers, json={"history": [ENTRY], "recording": RECORDING}).status_code == 200
    data = env.client.get("/api/account/data", headers=headers).json()
    assert data["favorites"] == ["song-a", "song-b"]  # duplicates collapse, order is kept
    assert data["history"] == [ENTRY] and data["recording"] == RECORDING and data["updatedAt"]
    assert env.client.put("/api/account/data", headers=headers, json={"recording": None}).status_code == 200
    data = env.client.get("/api/account/data", headers=headers).json()
    assert data["recording"] is None and data["favorites"] == ["song-a", "song-b"] and data["history"] == [ENTRY]


def test_practice_data_belongs_to_one_account(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    env.client.put("/api/account/data", headers=alice, json={"favorites": ["only-alice"]})
    assert env.client.get("/api/account/data", headers=bob).json()["favorites"] == []
    assert env.client.get("/api/account/data").status_code == 401
    assert env.client.put("/api/account/data", json={"favorites": []}).status_code == 401


def test_unknown_keys_in_an_entry_are_dropped(env):
    headers = env.login(ALICE)
    env.client.put("/api/account/data", headers=headers, json={"history": [{**ENTRY, "extra": "<script>"}]})
    assert env.client.get("/api/account/data", headers=headers).json()["history"] == [ENTRY]


@pytest.mark.parametrize("body", [
    {},
    {"favorites": "song-a"},
    {"favorites": ["<img src=x onerror=alert(1)>"]},
    {"favorites": ["ok"] * 501},
    {"favorites": [1]},
    {"history": [{**ENTRY, "id": "x\" onclick=\"alert(1)"}]},
    {"history": [{**ENTRY, "cover": "../../x"}]},
    {"history": [{**ENTRY, "score": "<b>9</b>"}]},
    {"history": [{**ENTRY, "bpm": True}]},
    {"history": [{**ENTRY, "title": ""}]},
    {"history": [{**ENTRY, "date": "<svg onload=1>"}]},
    {"history": [ENTRY] * 101},
    {"history": ["nope"]},
    {"recording": {"notes": [{"pad": "snare", "velocity": 2, "time": 0}], "duration": 1}},
    {"recording": {"notes": [{"pad": "<i>", "velocity": 0.5, "time": 0}], "duration": 1}},
    {"recording": {"notes": "x", "duration": 1}},
    {"recording": {"notes": [], "duration": float("1e9")}},
    {"other": 1},
])
def test_malformed_practice_data_is_rejected(env, body):
    headers = env.login(ALICE)
    response = env.client.put("/api/account/data", headers=headers, json=body)
    assert response.status_code == 400, response.text
    assert env.client.get("/api/account/data", headers=headers).json()["updatedAt"] is None


# ---- deletion ---------------------------------------------------------------------------------------------------

def test_deleting_an_account_needs_its_own_kind_of_code(env):
    headers = env.login(ALICE)
    env.clock.advance(61)
    env.request_code(ALICE)
    with_login_code = env.client.post("/api/account/delete", headers=headers, json={"code": env.outbox.code(ALICE)})
    assert with_login_code.status_code == 400 and error(with_login_code) == "code_invalid"
    password_code = env.account_code(headers, "password", ALICE)
    assert error(env.client.post("/api/account/delete", headers=headers, json={"code": password_code})) == "code_invalid"
    assert env.client.get("/api/account", headers=headers).status_code == 200


def test_deleting_an_account_removes_everything_at_once(env):
    here, elsewhere, bob = env.login(ALICE), env.login(ALICE), env.login(BOB)
    first_id = env.user_id(here)
    set_password(env, here, ALICE)
    elsewhere = env.login(ALICE)
    env.client.put("/api/account/data", headers=here, json={"favorites": ["song-a"], "history": [ENTRY]})
    env.client.put("/api/account/data", headers=bob, json={"favorites": ["bob-song"]})

    code = env.account_code(here, "delete", ALICE)
    assert env.client.post("/api/account/delete", headers=here, json={"code": code}).status_code == 200
    assert env.client.get("/api/account", headers=here).status_code == 401
    assert env.client.get("/api/account", headers=elsewhere).status_code == 401
    assert password_login(env, ALICE, "drum1234").status_code == 401

    conn = sqlite3.connect(env.settings.db_path)
    try:
        assert conn.execute("SELECT COUNT(*) FROM users WHERE phone = ?", (ALICE,)).fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM sessions WHERE user_id = ?", (first_id,)).fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM user_data WHERE user_id = ?", (first_id,)).fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM sms_codes WHERE phone = ?", (ALICE,)).fetchone()[0] == 0
        assert ALICE not in "\n".join(conn.iterdump())  # no trace of the number, the audit log included
        assert conn.execute("SELECT action FROM audit_log WHERE target_id = ? ORDER BY id DESC", (first_id,)).fetchone()[0] == "account.delete"
    finally:
        conn.close()
    assert env.client.get("/api/account/data", headers=bob).json()["favorites"] == ["bob-song"]  # nobody else is touched

    again = env.login(ALICE)  # the same phone may come back: as a new, empty account with a new id
    assert env.user_id(again) > first_id
    assert env.client.get("/api/account/data", headers=again).json()["favorites"] == []
    assert env.client.get("/api/account", headers=again).json()["user"]["hasPassword"] is False
