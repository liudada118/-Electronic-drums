"""圈子：任何登录的人都能创建，凭邀请码加入；圈内榜单只看圈子的成员，与公开榜的开关无关。"""
import json
import math
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest
from conftest import ALICE, BOB

CHARTS = json.loads((Path(__file__).resolve().parent.parent / "charts" / "all_charts.json").read_text(encoding="utf-8"))
SUNSET = CHARTS["sunset:easy:1.0"]
NEXT_MONDAY = 1_800_201_600      # 2027-01-18 00:00 CST; the test clock starts on Friday the 15th, 16:00 CST
STRANGER = "13833330003"


def error(response):
    return response.json()["error"]["code"]


def strikes(kept=None):
    notes = SUNSET["notes"] if kept is None else SUNSET["notes"][:kept]
    return [{"pad": note["pad"], "t": note["time"], "rating": "perfect", "deltaMs": 0, "noteId": None} for note in notes]


def submission(kept=None):
    events = strikes(kept)
    total = len(SUNSET["notes"])
    return {"itemId": "sunset", "difficulty": "easy", "speed": 1.0, "chartHash": SUNSET["hash"], "events": events,
            "stats": {"score": math.floor(100 * len(events) / total + 0.5), "hits": len(events),
                      "perfect": len(events), "good": 0, "miss": total - len(events), "wrong": 0, "extra": 0,
                      "maxCombo": len(events), "total": total},
            "duration": SUNSET["duration"]}


def submit(env, headers, body=None):
    return env.client.post("/api/scores", headers=headers, json=body or submission())


def make_circle(env, headers, name="家里"):
    response = env.client.post("/api/circles", headers=headers, json={"name": name})
    assert response.status_code == 200, response.text
    return response.json()["circle"]


def join(env, headers, invite_code):
    return env.client.post("/api/circles/join", headers=headers, json={"inviteCode": invite_code})


def circle_ids(env, headers):
    return [circle["id"] for circle in env.client.get("/api/circles", headers=headers).json()["circles"]]


def details(env, headers, circle_id):
    return env.client.get(f"/api/circles/{circle_id}", headers=headers)


def leaderboard(env, headers, circle_id, period="all", item_id="sunset"):
    return env.client.get(f"/api/circles/{circle_id}/leaderboard/{item_id}", headers=headers, params={"period": period})


# ---- creating and listing ---------------------------------------------------------------------------------------

def test_a_circle_is_created_with_an_invite_code_and_one_member(env):
    headers = env.login(ALICE)
    response = env.client.post("/api/circles", headers=headers, json={"name": "家里"})
    assert response.status_code == 200, response.text
    circle = response.json()["circle"]
    assert list(circle) == ["id", "name", "ownerId", "inviteCode", "memberCount", "createdAt"]
    assert circle["name"] == "家里" and circle["ownerId"] == env.user_id(headers) and circle["memberCount"] == 1
    assert re.fullmatch(r"[A-Za-z0-9]{12}", circle["inviteCode"])
    assert circle["createdAt"] == datetime.fromtimestamp(env.clock.now, timezone.utc).isoformat(timespec="seconds")
    assert circle_ids(env, headers) == [circle["id"]]


def test_the_creator_is_a_member_from_the_start(env):
    headers = env.login(ALICE)
    circle = make_circle(env, headers)
    answer = details(env, headers, circle["id"]).json()
    assert answer["circle"]["memberCount"] == 1
    assert answer["members"] == [{"userId": env.user_id(headers), "nickname": "鼓手0001", "joinedAt": circle["createdAt"]}]


def test_a_circle_name_is_cleaned_up(env):
    circle = make_circle(env, env.login(ALICE), "  三年级\n二班  ")
    assert circle["name"] == "三年级 二班"


@pytest.mark.parametrize("name", ["", "   ", "x" * 31, "a\u0000b", "bell\u0007", "a‮b"])
def test_bad_circle_names_are_refused(env, name):
    response = env.client.post("/api/circles", headers=env.login(ALICE), json={"name": name})
    assert response.status_code == 400 and error(response) == "invalid_circle_name"


def test_a_name_that_is_far_too_long_is_a_plain_400(env):
    response = env.client.post("/api/circles", headers=env.login(ALICE), json={"name": "x" * 201})
    assert response.status_code == 400 and error(response) == "invalid_request"


def test_a_person_can_make_many_circles_each_with_its_own_code(env):
    headers = env.login(ALICE)
    circles = [make_circle(env, headers, f"圈子{index}") for index in range(5)]
    assert len({circle["inviteCode"] for circle in circles}) == 5
    assert circle_ids(env, headers) == [circle["id"] for circle in circles]


def test_listing_shows_the_circles_a_person_belongs_to(env):
    alice, bob, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    first, second = make_circle(env, alice, "家里"), make_circle(env, alice, "学校")
    own = make_circle(env, bob, "乐队")
    assert join(env, bob, first["inviteCode"]).status_code == 200
    assert circle_ids(env, alice) == [first["id"], second["id"]]
    assert circle_ids(env, bob) == [first["id"], own["id"]]   # joined and own, in creation order
    assert circle_ids(env, stranger) == []


@pytest.mark.parametrize("method, path, body", [
    ("post", "/api/circles", {"name": "家里"}),
    ("get", "/api/circles", None),
    ("post", "/api/circles/join", {"inviteCode": "A1b2C3d4E5f6"}),
    ("get", "/api/circles/1", None),
    ("delete", "/api/circles/1", None),
    ("delete", "/api/circles/1/leave", None),
    ("delete", "/api/circles/1/members/2", None),
    ("get", "/api/circles/1/leaderboard/sunset", None),
])
def test_circle_actions_need_a_session(env, method, path, body):
    kwargs = {} if body is None else {"json": body}
    assert getattr(env.client, method)(path, **kwargs).status_code == 401


# ---- joining ----------------------------------------------------------------------------------------------------

def test_a_circle_is_joined_with_its_invite_code(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    response = join(env, friend, circle["inviteCode"])
    assert response.status_code == 200 and response.json()["circle"]["memberCount"] == 2
    assert circle_ids(env, friend) == [circle["id"]]
    answer = details(env, friend, circle["id"]).json()
    assert answer["circle"]["memberCount"] == 2
    assert [(member["userId"], member["nickname"]) for member in answer["members"]] == [
        (env.user_id(owner), "鼓手0001"), (env.user_id(friend), "鼓手0002")]
    assert all(list(member) == ["userId", "nickname", "joinedAt"] for member in answer["members"])
    assert answer["members"][0]["joinedAt"] <= answer["members"][1]["joinedAt"]   # the creator joined first


def test_joining_twice_leaves_one_membership(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    assert join(env, friend, circle["inviteCode"]).json()["circle"]["memberCount"] == 2
    again = join(env, friend, circle["inviteCode"])
    assert again.status_code == 200 and again.json()["circle"]["memberCount"] == 2
    assert len(details(env, owner, circle["id"]).json()["members"]) == 2


def test_a_wrong_invite_code_finds_no_circle(env):
    headers = env.login(ALICE)
    wrong = join(env, headers, "A1b2C3d4E5f6")
    assert wrong.status_code == 404 and error(wrong) == "circle_not_found"
    malformed = join(env, headers, "short")
    assert malformed.status_code == 400 and error(malformed) == "invalid_invite_code"


def test_an_invite_code_does_not_expire(env):
    circle = make_circle(env, env.login(ALICE))
    env.clock.advance(400 * 86400)   # more than a year later
    friend = env.login(BOB)
    response = join(env, friend, circle["inviteCode"])
    assert response.status_code == 200 and response.json()["circle"]["memberCount"] == 2


# ---- seeing a circle --------------------------------------------------------------------------------------------

def test_a_member_sees_the_circle_and_its_members(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner, "乐队")
    assert env.client.patch("/api/account", headers=owner, json={"nickname": "阿丽丝"}).status_code == 200
    join(env, friend, circle["inviteCode"])
    answer = details(env, friend, circle["id"])
    assert answer.status_code == 200 and list(answer.json()) == ["circle", "members"]
    assert answer.json()["circle"] == {**circle, "memberCount": 2}
    members = answer.json()["members"]
    assert [member["nickname"] for member in members] == ["阿丽丝", "鼓手0002"]
    assert all(datetime.fromisoformat(member["joinedAt"]).tzinfo is not None for member in members)


def test_a_non_member_cannot_access_a_circle(env):
    owner, stranger = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    refused = details(env, stranger, circle["id"])
    assert refused.status_code == 403 and error(refused) == "not_member"
    refused_board = leaderboard(env, stranger, circle["id"])
    assert refused_board.status_code == 403 and error(refused_board) == "not_member"
    refused_disband = env.client.delete(f"/api/circles/{circle['id']}", headers=stranger)
    assert refused_disband.status_code == 403 and error(refused_disband) == "not_owner"
    assert details(env, None, circle["id"]).status_code == 401
    assert details(env, stranger, 999).status_code == 404


# ---- disbanding, leaving and kicking ----------------------------------------------------------------------------

def test_the_owner_disbands_the_circle_and_its_memberships(env):
    owner, friend, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    assert env.client.delete(f"/api/circles/{circle['id']}", headers=friend).status_code == 403
    assert env.client.delete(f"/api/circles/{circle['id']}", headers=stranger).status_code == 403
    assert env.client.delete(f"/api/circles/{circle['id']}", headers=owner).status_code == 200
    assert details(env, owner, circle["id"]).status_code == 404
    assert circle_ids(env, friend) == []
    assert join(env, friend, circle["inviteCode"]).status_code == 404
    conn = sqlite3.connect(env.settings.db_path)
    try:
        assert conn.execute("SELECT COUNT(*) FROM circle_members").fetchone()[0] == 0   # the members went with it
    finally:
        conn.close()


def test_a_member_leaves_and_may_join_again(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    assert env.client.delete(f"/api/circles/{circle['id']}/leave", headers=friend).status_code == 200
    assert circle_ids(env, friend) == []
    assert details(env, friend, circle["id"]).status_code == 403
    assert details(env, owner, circle["id"]).json()["circle"]["memberCount"] == 1
    assert join(env, friend, circle["inviteCode"]).json()["circle"]["memberCount"] == 2


def test_the_owner_and_strangers_cannot_leave(env):
    owner, friend, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    owner_leave = env.client.delete(f"/api/circles/{circle['id']}/leave", headers=owner)
    assert owner_leave.status_code == 400 and error(owner_leave) == "owner_cannot_leave"
    stranger_leave = env.client.delete(f"/api/circles/{circle['id']}/leave", headers=stranger)
    assert stranger_leave.status_code == 403 and error(stranger_leave) == "not_member"
    assert env.client.delete(f"/api/circles/{circle['id']}/leave", headers=friend).status_code == 200


def test_the_owner_kicks_a_member(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    friend_id = env.user_id(friend)
    assert env.client.delete(f"/api/circles/{circle['id']}/members/{friend_id}", headers=owner).status_code == 200
    assert circle_ids(env, friend) == []
    assert details(env, friend, circle["id"]).status_code == 403
    assert details(env, owner, circle["id"]).json()["circle"]["memberCount"] == 1
    again = env.client.delete(f"/api/circles/{circle['id']}/members/{friend_id}", headers=owner)
    assert again.status_code == 404 and error(again) == "member_not_found"


def test_only_the_owner_kicks_and_never_themselves(env):
    owner, friend, other = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    join(env, other, circle["inviteCode"])
    not_owner = env.client.delete(f"/api/circles/{circle['id']}/members/{env.user_id(other)}", headers=friend)
    assert not_owner.status_code == 403 and error(not_owner) == "not_owner"
    self_kick = env.client.delete(f"/api/circles/{circle['id']}/members/{env.user_id(owner)}", headers=owner)
    assert self_kick.status_code == 400 and error(self_kick) == "cannot_kick_owner"
    missing = env.client.delete(f"/api/circles/{circle['id']}/members/9999", headers=owner)
    assert missing.status_code == 404 and error(missing) == "member_not_found"


# ---- the circle board -------------------------------------------------------------------------------------------

def test_the_circle_board_shows_only_its_members_best_runs(env):
    owner, friend, outsider = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    assert submit(env, owner).status_code == 200
    assert submit(env, friend, submission(kept=18)).status_code == 200
    assert submit(env, outsider).status_code == 200
    answer = leaderboard(env, owner, circle["id"])
    assert answer.status_code == 200
    body = answer.json()
    assert list(body) == ["period", "itemId", "updatedAt", "entries"]
    assert body["period"] == "all" and body["itemId"] == "sunset"
    assert [(entry["rank"], entry["userId"], entry["score"], entry["hits"]) for entry in body["entries"]] == [
        (1, env.user_id(owner), 100, 36), (2, env.user_id(friend), 50, 18)]
    assert env.user_id(outsider) not in [entry["userId"] for entry in body["entries"]]


def test_the_circle_board_includes_members_who_opted_out_of_the_public_board(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    assert submit(env, owner).status_code == 200
    assert submit(env, friend).status_code == 200
    assert env.client.patch("/api/account/board", headers=friend, json={"onBoard": False}).status_code == 200
    assert [entry["userId"] for entry in env.client.get("/api/leaderboard/sunset").json()["entries"]] == [
        env.user_id(owner)]
    answer = leaderboard(env, owner, circle["id"]).json()
    assert [entry["userId"] for entry in answer["entries"]] == [env.user_id(owner), env.user_id(friend)]


def test_the_circle_board_has_the_same_week_and_all_periods(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    assert submit(env, owner).status_code == 200
    assert len(leaderboard(env, owner, circle["id"], "week").json()["entries"]) == 1
    env.clock.now = NEXT_MONDAY
    week = leaderboard(env, owner, circle["id"], "week").json()
    assert week["period"] == "week" and week["entries"] == []
    assert len(leaderboard(env, owner, circle["id"]).json()["entries"]) == 1


def test_a_circle_board_rejects_an_unknown_period(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    response = leaderboard(env, owner, circle["id"], "month")
    assert response.status_code == 400 and error(response) == "invalid_request"


def test_a_circle_board_for_an_unknown_circle_is_not_found(env):
    response = leaderboard(env, env.login(ALICE), 999)
    assert response.status_code == 404 and error(response) == "circle_not_found"
