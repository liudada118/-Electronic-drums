"""The fixed admin account: configured in the environment, signed in with username and password, no SMS."""
import dataclasses

import pytest

from account_service import security
from account_service.config import ConfigError, load_settings

from conftest import ADMIN, Env

USER = "operator"
PASSWORD = "sample-pass-1"


def fixed_admin_env(tmp_path, **overrides):
    return Env(tmp_path, environ={"ACCOUNT_ADMIN_PHONES": ""}, admin_user=USER,
               admin_password_hash=security.hash_password(PASSWORD), **overrides)


def sign_in(env, username=USER, password=PASSWORD):
    response = env.client.post("/api/admin/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["token"]}


def test_admin_user_and_hash_must_come_together(tmp_path):
    base = {"ACCOUNT_DB_PATH": str(tmp_path / "accounts.sqlite3")}
    with pytest.raises(ConfigError):
        load_settings({**base, "ACCOUNT_ADMIN_USER": USER}, env_file=None)
    with pytest.raises(ConfigError):
        load_settings({**base, "ACCOUNT_ADMIN_PASSWORD_HASH": security.hash_password(PASSWORD)}, env_file=None)


def test_phone_admins_and_fixed_account_are_exclusive(tmp_path):
    with pytest.raises(ConfigError, match="只能用一种"):
        load_settings({"ACCOUNT_DB_PATH": str(tmp_path / "accounts.sqlite3"), "ACCOUNT_ADMIN_PHONES": ADMIN,
                       "ACCOUNT_ADMIN_USER": USER, "ACCOUNT_ADMIN_PASSWORD_HASH": security.hash_password(PASSWORD)},
                      env_file=None)


def test_a_clear_text_password_in_place_of_the_hash_is_refused(tmp_path):
    with pytest.raises(ConfigError, match="哈希"):
        load_settings({"ACCOUNT_DB_PATH": str(tmp_path / "accounts.sqlite3"), "ACCOUNT_ADMIN_USER": USER,
                       "ACCOUNT_ADMIN_PASSWORD_HASH": PASSWORD}, env_file=None)


def test_the_login_page_is_told_which_sign_in_to_show(tmp_path):
    assert fixed_admin_env(tmp_path).client.get("/api/config").json()["adminLogin"] is True


def test_phone_mode_keeps_the_phone_sign_in(env):
    assert env.client.get("/api/config").json()["adminLogin"] is False


def test_fixed_admin_signs_in_without_a_code(tmp_path):
    env = fixed_admin_env(tmp_path)
    headers = sign_in(env)
    me = env.client.get("/api/admin/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["user"]["nickname"] == USER and me.json()["user"]["role"] == "admin"
    # The fixed admin account is not a member account: no profile, password or practice data.
    assert env.client.get("/api/account", headers=headers).status_code == 403
    assert env.client.get("/api/admin/users", headers=headers).status_code == 200
    assert env.client.get("/api/admin/songs", headers=headers).status_code == 200


def test_wrong_password_and_unknown_username_are_refused(tmp_path):
    env = fixed_admin_env(tmp_path)
    for username, password in ((USER, "wrong-password"), ("nobody", PASSWORD), (USER, "")):
        response = env.client.post("/api/admin/login", json={"username": username, "password": password})
        assert response.status_code in (400, 401), response.text


def test_ten_wrong_passwords_lock_the_account_for_fifteen_minutes(tmp_path):
    env = fixed_admin_env(tmp_path)
    for _ in range(10):
        assert env.client.post("/api/admin/login", json={"username": USER, "password": "nope"}).status_code == 401
    blocked = env.client.post("/api/admin/login", json={"username": USER, "password": PASSWORD})
    assert blocked.status_code == 429 and blocked.json()["error"]["code"] == "password_locked"
    env.clock.advance(15 * 60 + 1)
    assert env.client.post("/api/admin/login", json={"username": USER, "password": PASSWORD}).status_code == 200


def test_admin_login_is_disabled_when_not_configured(tmp_path):
    env = Env(tmp_path)  # phone admin only
    response = env.client.post("/api/admin/login", json={"username": USER, "password": PASSWORD})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "admin_login_disabled"


def test_logout_ends_the_admin_session(tmp_path):
    env = fixed_admin_env(tmp_path)
    headers = sign_in(env)
    assert env.client.post("/api/auth/logout", headers=headers).status_code == 200
    assert env.client.get("/api/admin/me", headers=headers).status_code == 401


def test_removing_the_configuration_ends_open_admin_sessions(tmp_path):
    env = fixed_admin_env(tmp_path)
    headers = sign_in(env)
    env.start(admin_user="", admin_password_hash="")
    assert env.client.get("/api/admin/me", headers=headers).status_code == 401


def test_changing_the_password_ends_open_admin_sessions(tmp_path):
    env = fixed_admin_env(tmp_path)
    headers = sign_in(env)
    env.start(admin_password_hash=security.hash_password("another-pass-2"))
    assert env.client.get("/api/admin/me", headers=headers).status_code == 401
    assert env.client.get("/api/admin/me", headers=sign_in(env, password="another-pass-2")).status_code == 200


def test_fixed_admin_actions_on_accounts_are_audited_as_actor_zero(tmp_path):
    env = fixed_admin_env(tmp_path)
    member = env.login("13811110001")
    headers = sign_in(env)
    user_id = env.user_id(member)
    assert env.client.post(f"/api/admin/users/{user_id}/disable", headers=headers).status_code == 200
    entry = env.client.get("/api/admin/audit", headers=headers).json()["items"][0]
    assert (entry["action"], entry["actorId"], entry["targetId"]) == ("admin.disable", 0, user_id)


def test_expired_admin_session_is_refused(tmp_path):
    env = fixed_admin_env(tmp_path)
    headers = sign_in(env)
    env.clock.advance(12 * 3600 + 1)  # ADMIN_SESSION_HOURS
    assert env.client.get("/api/admin/me", headers=headers).status_code == 401


def test_phone_admin_still_works_alongside_its_own_path(tmp_path):
    # The old path is unchanged: ACCOUNT_ADMIN_PHONES grants the role and the user signs in with a code.
    env = Env(tmp_path)
    headers = env.login(ADMIN)
    assert env.client.get("/api/admin/users", headers=headers).status_code == 200
    assert env.client.post("/api/admin/login", json={"username": USER, "password": PASSWORD}).status_code == 403
    assert not dataclasses.asdict(env.settings)["admin_password_hash"]
