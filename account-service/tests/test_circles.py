"""圈子：任何登录的人都能创建，凭邀请码加入；公开的圈子也能被推荐、免邀请码加入，人数有上限。"""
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
DAVE = "13844440004"
EASY = {"difficulty": "easy", "speed": 1.0}   # the scores below are 基础 at 1×, so the boards read that way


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


def join_by_id(env, headers, circle_id):
    return env.client.post(f"/api/circles/{circle_id}/join", headers=headers)


def update(env, headers, circle_id, **body):
    return env.client.patch(f"/api/circles/{circle_id}", headers=headers, json=body)


def recommended(env, headers):
    response = env.client.get("/api/circles/recommended", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["circles"]


def dismiss(env, headers, circle_id):
    return env.client.post("/api/circles/recommended/dismiss", headers=headers, json={"circleId": circle_id})


def make_public(env, headers, name="公开圈", cap=50):
    circle = make_circle(env, headers, name)
    response = update(env, headers, circle["id"], visibility="public", memberCap=cap)
    assert response.status_code == 200, response.text
    return response.json()["circle"]


def feature(env, circle_id):
    """What only the operators can do: make a circle featured."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        conn.execute("UPDATE circles SET visibility = 'featured' WHERE id = ?", (circle_id,))
        conn.commit()
    finally:
        conn.close()


def circle_ids(env, headers):
    return [circle["id"] for circle in env.client.get("/api/circles", headers=headers).json()["circles"]]


def details(env, headers, circle_id):
    return env.client.get(f"/api/circles/{circle_id}", headers=headers)


def leaderboard(env, headers, circle_id, period="all", difficulty="easy", speed=1.0, item_id="sunset"):
    return env.client.get(f"/api/circles/{circle_id}/leaderboard/{item_id}",
                          headers=headers, params={"period": period, "difficulty": difficulty, "speed": speed})


# ---- creating and listing ---------------------------------------------------------------------------------------

def test_a_circle_is_created_with_an_invite_code_and_one_member(env):
    headers = env.login(ALICE)
    response = env.client.post("/api/circles", headers=headers, json={"name": "家里"})
    assert response.status_code == 200, response.text
    circle = response.json()["circle"]
    assert list(circle) == ["id", "name", "ownerId", "inviteCode", "memberCount", "createdAt", "visibility", "memberCap"]
    assert circle["name"] == "家里" and circle["ownerId"] == env.user_id(headers) and circle["memberCount"] == 1
    assert circle["visibility"] == "private" and circle["memberCap"] == 0   # invite code only, no limit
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
    ("post", "/api/circles/1/join", None),
    ("patch", "/api/circles/1", {"visibility": "public", "memberCap": 50}),
    ("get", "/api/circles/recommended", None),
    ("post", "/api/circles/recommended/dismiss", {"circleId": 1}),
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
    assert list(body) == ["period", "itemId", "difficulty", "speed", "updatedAt", "entries"]
    assert body["period"] == "all" and body["itemId"] == "sunset"
    assert body["difficulty"] == "easy" and body["speed"] == 1.0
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
    assert [entry["userId"] for entry in env.client.get("/api/leaderboard/sunset", params=EASY).json()["entries"]] == [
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


def test_a_circle_board_is_split_by_difficulty_and_speed_like_the_public_one(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    assert submit(env, owner).status_code == 200   # 基础 at 1×
    for difficulty in ("easy", "normal"):
        for speed in (0.75, 1.0, 1.25):
            answer = leaderboard(env, owner, circle["id"], difficulty=difficulty, speed=speed).json()
            assert (answer["difficulty"], answer["speed"]) == (difficulty, speed)
            assert len(answer["entries"]) == (1 if (difficulty, speed) == ("easy", 1.0) else 0), (difficulty, speed)
    plain = env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset", headers=owner).json()   # no key: 进阶 at 1×
    assert (plain["difficulty"], plain["speed"], plain["entries"]) == ("normal", 1.0, [])
    refused = leaderboard(env, owner, circle["id"], speed=0.5)
    assert refused.status_code == 400 and error(refused) == "invalid_request"


def test_a_circle_board_rejects_an_unknown_period(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    response = leaderboard(env, owner, circle["id"], "month")
    assert response.status_code == 400 and error(response) == "invalid_request"


def test_a_circle_board_for_an_unknown_circle_is_not_found(env):
    response = leaderboard(env, env.login(ALICE), 999)
    assert response.status_code == 404 and error(response) == "circle_not_found"


# ---- visibility, the member cap and recommendations -------------------------------------------------------------

def test_an_owner_opens_the_circle_and_sets_a_cap(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    answer = update(env, owner, circle["id"], visibility="public", memberCap=50)
    assert answer.status_code == 200
    assert answer.json()["circle"] == {**circle, "visibility": "public", "memberCap": 50}
    assert details(env, owner, circle["id"]).json()["circle"]["visibility"] == "public"

    closed = update(env, owner, circle["id"], visibility="private", memberCap=0)
    assert closed.status_code == 200
    assert (closed.json()["circle"]["visibility"], closed.json()["circle"]["memberCap"]) == ("private", 0)

    no_limit = update(env, owner, circle["id"], visibility="private", memberCap=200)
    assert no_limit.json()["circle"]["memberCap"] == 200

    full_cap = update(env, owner, circle["id"], visibility="private", memberCap=1)   # already has its owner
    assert full_cap.status_code == 200 and full_cap.json()["circle"]["memberCap"] == 1   # below the count is allowed


@pytest.mark.parametrize("visibility, cap", [
    ("private", 201), ("private", -1), ("private", True), ("private", "50"), ("private", None),
    ("public", 0), ("public", 1), ("public", 201), ("public", "50"), ("public", 2.0),
    ("everyone", 50), ("", 50),
])
def test_a_bad_visibility_or_cap_is_refused(env, visibility, cap):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    response = update(env, owner, circle["id"], visibility=visibility, memberCap=cap)
    assert response.status_code == 400, response.text
    assert error(response) in ("invalid_visibility", "invalid_member_cap")
    assert details(env, owner, circle["id"]).json()["circle"]["visibility"] == "private"


@pytest.mark.parametrize("body", [{"visibility": "public", "memberCap": 50, "extra": 1}, {"memberCap": 50},
                                  {"visibility": "public"}, {"visibility": None, "memberCap": 50},
                                  {"visibility": 1, "memberCap": 50}])
def test_the_patch_body_has_an_exact_shape(env, body):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    response = env.client.patch(f"/api/circles/{circle['id']}", headers=owner, json=body)
    assert response.status_code == 400 and error(response) == "invalid_request"


def test_only_the_owner_changes_the_circle(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    refused = update(env, friend, circle["id"], visibility="public", memberCap=50)
    assert refused.status_code == 403 and error(refused) == "not_owner"
    assert update(env, friend, 999, visibility="public", memberCap=50).status_code == 404
    assert details(env, owner, circle["id"]).json()["circle"]["visibility"] == "private"


def test_a_featured_circle_is_the_operators_to_change(env):
    owner = env.login(ALICE)
    circle = make_circle(env, owner)
    refused_to_feature = update(env, owner, circle["id"], visibility="featured", memberCap=50)
    assert refused_to_feature.status_code == 403 and error(refused_to_feature) == "featured_reserved"
    feature(env, circle["id"])
    refused = update(env, owner, circle["id"], visibility="private", memberCap=0)
    assert refused.status_code == 403 and error(refused) == "circle_featured"
    assert (details(env, owner, circle["id"]).json()["circle"]["visibility"],
            details(env, owner, circle["id"]).json()["circle"]["memberCap"]) == ("featured", 0)


def test_a_public_circle_is_joined_by_id_and_a_private_one_is_not(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_public(env, owner)
    response = join_by_id(env, friend, circle["id"])
    assert response.status_code == 200 and response.json()["circle"]["memberCount"] == 2
    assert circle_ids(env, friend) == [circle["id"]]
    again = join_by_id(env, friend, circle["id"])   # joining twice is not an error
    assert again.status_code == 200 and again.json()["circle"]["memberCount"] == 2
    assert join_by_id(env, friend, 999).status_code == 404

    private = make_circle(env, owner, "私密")
    assert re.fullmatch(r"[A-Za-z0-9]{12}", private["inviteCode"])
    refused = join_by_id(env, friend, private["id"])
    assert refused.status_code == 403 and error(refused) == "circle_private"
    assert refused.json()["error"]["message"] == "这个圈子只能凭邀请码加入"
    assert circle_ids(env, friend) == [circle["id"]]


def test_a_full_public_circle_refuses_new_members(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = make_public(env, owner, cap=2)
    assert join_by_id(env, friend, circle["id"]).status_code == 200
    late = env.login(STRANGER)
    refused = join_by_id(env, late, circle["id"])
    assert refused.status_code == 409 and error(refused) == "circle_full"
    assert refused.json()["error"]["message"] == "这个圈子已经满员了"
    assert circle_ids(env, late) == []
    assert join_by_id(env, friend, circle["id"]).status_code == 200   # already in, even though it is full


def test_the_cap_also_holds_at_the_invite_code(env):
    owner = env.login(ALICE)
    private = make_circle(env, owner)
    join(env, env.login(BOB), private["inviteCode"])
    assert update(env, owner, private["id"], visibility="private", memberCap=2).status_code == 200
    late = env.login(STRANGER)
    refused = join(env, late, private["inviteCode"])
    assert refused.status_code == 409 and error(refused) == "circle_full"
    assert circle_ids(env, late) == []
    assert join(env, env.login(BOB), private["inviteCode"]).status_code == 200   # already a member


def test_lowering_the_cap_keeps_everyone_already_in(env):
    owner, first, second = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_public(env, owner, cap=3)
    assert join_by_id(env, first, circle["id"]).status_code == 200
    assert join_by_id(env, second, circle["id"]).status_code == 200
    assert update(env, owner, circle["id"], visibility="public", memberCap=2).json()["circle"]["memberCount"] == 3
    assert len(details(env, owner, circle["id"]).json()["members"]) == 3
    assert join_by_id(env, env.login(DAVE), circle["id"]).status_code == 409


def test_recommendations_are_open_circles_i_am_not_in_and_have_not_waved_away(env):
    alice, bob, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    private = make_circle(env, alice, "私密")
    public = make_public(env, alice, "公开")
    featured = make_circle(env, bob, "精选")
    feature(env, featured["id"])
    assert [circle["id"] for circle in recommended(env, stranger)] == [featured["id"], public["id"]]
    assert all(circle["inviteCode"] == "" for circle in recommended(env, stranger))

    assert join_by_id(env, stranger, public["id"]).status_code == 200
    assert [circle["id"] for circle in recommended(env, stranger)] == [featured["id"]]   # not again once joined
    assert [circle["id"] for circle in recommended(env, bob)] == [public["id"]]         # not their own/joined one
    assert [circle["id"] for circle in recommended(env, alice)] == [featured["id"]]
    assert private["id"] not in [circle["id"] for circle in recommended(env, alice)]   # never suggested, even to its owner


def test_a_waved_away_circle_is_not_suggested_again(env):
    owner, stranger = env.login(ALICE), env.login(BOB)
    first, second = make_public(env, owner, "先"), make_public(env, owner, "后")
    assert [circle["id"] for circle in recommended(env, stranger)] == [first["id"], second["id"]]
    assert dismiss(env, stranger, first["id"]).json() == {"ok": True}
    assert [circle["id"] for circle in recommended(env, stranger)] == [second["id"]]
    assert dismiss(env, stranger, first["id"]).json() == {"ok": True}   # dismissing twice is fine
    assert [circle["id"] for circle in recommended(env, stranger)] == [second["id"]]
    gone = dismiss(env, stranger, 9999)
    assert gone.status_code == 404 and error(gone) == "circle_not_found"


def test_a_full_circle_is_not_suggested(env):
    owner, stranger = env.login(ALICE), env.login(BOB)
    circle = make_public(env, owner, cap=2)
    assert join_by_id(env, stranger, circle["id"]).status_code == 200
    assert recommended(env, env.login(DAVE)) == []   # full: two of two, nobody new is suggested
    assert update(env, owner, circle["id"], visibility="public", memberCap=3).status_code == 200
    assert [item["id"] for item in recommended(env, env.login(DAVE))] == [circle["id"]]


def test_at_most_three_are_suggested_featured_first_then_the_busiest(env):
    alice, bob, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    quiet = make_public(env, alice, "安静")
    busy = make_public(env, alice, "热闹")
    assert join_by_id(env, bob, busy["id"]).status_code == 200   # two members
    chosen = make_circle(env, bob, "精选")
    feature(env, chosen["id"])
    make_public(env, alice, "第四")   # open, but only three fit
    answer = recommended(env, stranger)
    assert len(answer) == 3
    assert [circle["id"] for circle in answer] == [chosen["id"], busy["id"], quiet["id"]]


def test_default_circle_is_offered_even_when_other_recommendations_are_busier(env):
    owner, member, stranger = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    default = make_public(env, owner, "矩侨工业")
    feature(env, default["id"])
    popular = make_public(env, owner, "人气圈")
    assert join_by_id(env, member, popular["id"]).status_code == 200
    featured = make_circle(env, member, "精选")
    feature(env, featured["id"])
    make_public(env, owner, "第四个")
    assert [circle["id"] for circle in recommended(env, stranger)] == [default["id"], featured["id"], popular["id"]]
    assert dismiss(env, stranger, default["id"]).status_code == 200
    assert default["id"] not in [circle["id"] for circle in recommended(env, stranger)]


def test_my_rank_in_a_circle_is_counted_inside_it(env):
    owner, friend, outsider = env.login(ALICE), env.login(BOB), env.login(STRANGER)
    circle = make_circle(env, owner)
    join(env, friend, circle["inviteCode"])
    assert submit(env, owner).status_code == 200                  # 100
    assert submit(env, friend, submission(kept=18)).status_code == 200   # 50
    assert submit(env, outsider).status_code == 200               # 100, but not a member
    url = "/api/leaderboard/sunset/me"
    params = {**EASY, "circleId": circle["id"]}
    mine = env.client.get(url, headers=friend, params=params)
    assert mine.status_code == 200
    answer = mine.json()["best"]
    assert (answer["score"], answer["rank"]) == (50, 2)          # the outsider's 100 is on another board
    assert env.client.get(url, headers=owner, params=params).json()["best"]["rank"] == 1
    refused = env.client.get(url, headers=outsider, params=params)
    assert refused.status_code == 403 and error(refused) == "not_member"
    assert env.client.get(url, headers=friend, params={**EASY, "circleId": 999}).status_code == 404

    env.client.patch("/api/account/board", headers=friend, json={"onBoard": False})
    hidden = env.client.get(url, headers=friend, params=params).json()["best"]   # opted out, still ranked in the circle
    assert (hidden["score"], hidden["rank"]) == (50, 2)
    public = env.client.get(url, headers=friend, params=EASY).json()["best"]
    assert (public["score"], public["rank"]) == (50, None)
