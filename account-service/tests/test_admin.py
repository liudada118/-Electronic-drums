"""Admin rights come from the configuration only; every admin action is recorded."""
import sqlite3

import pytest
from conftest import ADMIN, ALICE, BOB


def error(response):
    return response.json()["error"]["code"]


def test_admin_rights_come_from_the_configuration(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    assert env.client.get("/api/account", headers=admin).json()["user"]["role"] == "admin"
    assert env.client.get("/api/account", headers=alice).json()["user"]["role"] == "user"
    assert env.client.get("/api/admin/users", headers=admin).status_code == 200


@pytest.mark.parametrize("method, path", [
    ("get", "/api/admin/users"), ("get", "/api/admin/audit"), ("post", "/api/admin/users/1/disable"),
    ("post", "/api/admin/users/1/enable"), ("post", "/api/admin/users/1/logout"),
    ("post", "/api/admin/users/1/clear-password"), ("delete", "/api/admin/users/1"),
])
def test_admin_endpoints_refuse_everyone_else(env, method, path):
    env.login(ADMIN)  # user 1 exists, so a refusal is about rights and not about a missing account
    anonymous = getattr(env.client, method)(path)
    assert anonymous.status_code == 401
    ordinary = getattr(env.client, method)(path, headers=env.login(ALICE))
    assert ordinary.status_code == 403 and error(ordinary) == "forbidden"


def test_no_request_can_grant_admin_rights(env):
    alice = env.login(ALICE)
    for body in ({"nickname": "x", "role": "admin"}, {"role": "admin"}):
        assert env.client.patch("/api/account", headers=alice, json=body).status_code == 400
    assert env.client.get("/api/account", headers=alice).json()["user"]["role"] == "user"
    assert env.client.get("/api/admin/users", headers=alice).status_code == 403


def test_rights_follow_the_configuration_after_a_restart(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    env.start(admin_phones=frozenset({ALICE}))
    assert env.client.get("/api/admin/users", headers=admin).status_code == 403
    assert env.client.get("/api/admin/users", headers=alice).status_code == 200


def test_listing_masks_phones_and_can_search_filter_and_page(env):
    admin = env.login(ADMIN)
    alice, _bob = env.login(ALICE), env.login(BOB)
    env.client.patch("/api/account", headers=alice, json={"nickname": "100%_drummer"})
    listing = env.client.get("/api/admin/users", headers=admin).json()
    assert listing["total"] == 3 and [item["phone"] for item in listing["items"]] == ["138****0002", "138****0001", "138****0000"]
    assert ALICE not in str(listing) and "password" not in str(listing).replace("hasPassword", "")
    assert listing["items"][1]["sessions"] == 1 and listing["items"][1]["status"] == "active"

    def ids(**params):
        return [item["phone"] for item in env.client.get("/api/admin/users", headers=admin, params=params).json()["items"]]

    assert ids(query=ALICE) == ["138****0001"]          # whole number
    assert ids(query="0002") == ["138****0002"]         # last four digits
    assert ids(query="drummer") == ["138****0001"]      # nickname
    assert ids(query="%") == ["138****0001"]            # a wildcard is searched as text
    assert ids(query="1381111") == []                   # no probing for parts of a number
    assert ids(page=2, pageSize=2) == ["138****0000"]
    env.client.post(f"/api/admin/users/{env.user_id(alice)}/disable", headers=admin)
    assert ids(status="disabled") == ["138****0001"] and len(ids(status="active")) == 2
    assert env.client.get("/api/admin/users", headers=admin, params={"pageSize": 500}).status_code == 400


def test_disabling_signs_the_account_out_and_blocks_every_way_back_in(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    code = env.account_code(alice, "password", ALICE)
    env.client.put("/api/account/password", headers=alice, json={"newPassword": "drum1234", "code": code})
    alice_id = env.user_id(alice)

    disabled = env.client.post(f"/api/admin/users/{alice_id}/disable", headers=admin)
    assert disabled.status_code == 200 and disabled.json()["user"]["status"] == "disabled" and disabled.json()["user"]["sessions"] == 0
    assert env.client.get("/api/account", headers=alice).status_code == 401
    env.clock.advance(61)
    env.request_code(ALICE)
    by_code = env.client.post("/api/auth/login", json={"phone": ALICE, "code": env.outbox.code(ALICE)})
    assert by_code.status_code == 403 and error(by_code) == "account_disabled"
    by_password = env.client.post("/api/auth/login/password", json={"phone": ALICE, "password": "drum1234"})
    assert by_password.status_code == 403 and error(by_password) == "account_disabled"

    assert env.client.post(f"/api/admin/users/{alice_id}/enable", headers=admin).json()["user"]["status"] == "active"
    assert env.client.get("/api/account", headers=env.login(ALICE)).status_code == 200


def test_force_logout_and_clearing_a_password(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    code = env.account_code(alice, "password", ALICE)
    env.client.put("/api/account/password", headers=alice, json={"newPassword": "drum1234", "code": code})
    alice_id = env.user_id(alice)

    assert env.client.post(f"/api/admin/users/{alice_id}/logout", headers=admin).json()["user"]["sessions"] == 0
    assert env.client.get("/api/account", headers=alice).status_code == 401
    alice = env.login(ALICE)

    cleared = env.client.post(f"/api/admin/users/{alice_id}/clear-password", headers=admin).json()["user"]
    assert cleared["hasPassword"] is False and cleared["sessions"] == 0
    assert env.client.post("/api/auth/login/password", json={"phone": ALICE, "password": "drum1234"}).status_code == 401
    assert env.client.get("/api/account", headers=env.login(ALICE)).status_code == 200  # codes still work


def test_admin_delete_removes_the_account_and_its_data(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    env.client.put("/api/account/data", headers=alice, json={"favorites": ["song-a"]})
    alice_id = env.user_id(alice)
    assert env.client.delete(f"/api/admin/users/{alice_id}", headers=admin).status_code == 200
    assert env.client.get("/api/account", headers=alice).status_code == 401
    assert env.client.get("/api/admin/users", headers=admin).json()["total"] == 1
    assert error(env.client.delete(f"/api/admin/users/{alice_id}", headers=admin)) == "user_not_found"
    conn = sqlite3.connect(env.settings.db_path)
    try:
        assert conn.execute("SELECT COUNT(*) FROM user_data").fetchone()[0] == 0
        assert ALICE not in "\n".join(conn.iterdump())
    finally:
        conn.close()


def test_admin_accounts_cannot_be_acted_on_from_the_console(env):
    admin = env.login(ADMIN)
    admin_id = env.user_id(admin)
    for action in ("disable", "logout", "clear-password"):
        refused = env.client.post(f"/api/admin/users/{admin_id}/{action}", headers=admin)
        assert refused.status_code == 403 and error(refused) == "target_is_admin"
    assert error(env.client.delete(f"/api/admin/users/{admin_id}", headers=admin)) == "target_is_admin"
    assert env.client.get("/api/account", headers=admin).status_code == 200
    assert env.client.post("/api/admin/users/999/disable", headers=admin).status_code == 404
    assert env.client.post(f"/api/admin/users/{admin_id}/promote", headers=admin).status_code == 400


def test_every_admin_action_is_in_the_audit_log_without_personal_data(env):
    admin, alice = env.login(ADMIN), env.login(ALICE)
    admin_id, alice_id = env.user_id(admin), env.user_id(alice)
    for action in ("disable", "enable", "logout", "clear-password"):
        env.client.post(f"/api/admin/users/{alice_id}/{action}", headers=admin)
    env.client.delete(f"/api/admin/users/{alice_id}", headers=admin)
    env.client.post(f"/api/admin/users/{admin_id}/disable", headers=admin)  # refused: nothing happened, nothing logged

    audit = env.client.get("/api/admin/audit", headers=admin).json()
    actions = [(item["action"], item["actorId"], item["targetId"]) for item in audit["items"]]
    assert actions[:5] == [("admin.delete", admin_id, alice_id), ("admin.clear-password", admin_id, alice_id),
                           ("admin.logout", admin_id, alice_id), ("admin.enable", admin_id, alice_id),
                           ("admin.disable", admin_id, alice_id)]
    assert ("account.create", alice_id, alice_id) in actions and audit["total"] == len(actions)
    assert all(item["createdAt"] for item in audit["items"])
    assert "138" not in str(audit) and "鼓手" not in str(audit)
