"""排行榜：service 重新判定每次成绩；每首曲目按难度和速度各有一张榜，每人只留最好的一次，分周榜和总榜。"""
import json
import math
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest
from conftest import ALICE, BOB

from account_service.service import monday_00_cst
from account_service.validation import Invalid

CHARTS = json.loads((Path(__file__).resolve().parent.parent / "charts" / "all_charts.json").read_text(encoding="utf-8"))
SUNSET = CHARTS["sunset:easy:1.0"]           # a short song: one chart for each speed
FUNKORAMA = CHARTS["full-funkorama:easy"]    # a full song: speed only changes the playback
LESSON = CHARTS["lesson-pulse:easy:1.0"]     # a lesson: it never appears on a board
NEXT_MONDAY = 1_800_201_600                  # 2027-01-18 00:00 CST; the test clock starts on Friday the 15th, 16:00 CST
CAROL = "13833330003"
KEYS = [(difficulty, speed) for difficulty in ("easy", "normal") for speed in (0.75, 1.0, 1.25)]   # the six boards


def error(response):
    return response.json()["error"]["code"]


def strikes(chart, kept=None):
    """The strikes of a run that plays the chart from its start; the service counts the rest as misses."""
    notes = chart["notes"] if kept is None else chart["notes"][:kept]
    return [{"pad": note["pad"], "t": note["time"], "rating": "perfect", "deltaMs": 0, "noteId": None} for note in notes]


def submission(item_id="sunset", chart=SUNSET, difficulty="easy", speed=1.0, kept=None, score=None,
               duration=None, **changes):
    events = strikes(chart, kept)
    total = len(chart["notes"])
    body = {"itemId": item_id, "difficulty": difficulty, "speed": speed, "chartHash": chart["hash"],
            "events": events,
            "stats": {"score": math.floor(100 * len(events) / total + 0.5) if score is None else score,
                      "hits": len(events), "perfect": len(events), "good": 0, "miss": total - len(events),
                      "wrong": 0, "extra": 0, "maxCombo": len(events), "total": total},
            "duration": chart["duration"] if duration is None else duration}
    body.update(changes)
    return body


def submit(env, headers, body):
    return env.client.post("/api/scores", headers=headers, json=body)


# The runs below are 基础 (easy) at 1× unless a test says otherwise, so that is the board the helpers read.
def board(env, item_id, period="all", difficulty="easy", speed=1.0):
    return env.client.get(f"/api/leaderboard/{item_id}",
                          params={"period": period, "difficulty": difficulty, "speed": speed})


def entries(env, item_id, period="all", difficulty="easy", speed=1.0):
    return board(env, item_id, period, difficulty, speed).json()["entries"]


def best(env, headers, item_id, period="all", difficulty="easy", speed=1.0):
    return env.client.get(f"/api/leaderboard/{item_id}/me", headers=headers,
                          params={"period": period, "difficulty": difficulty, "speed": speed})


def rank(env, headers, item_id="sunset", **params):
    return best(env, headers, item_id, **params).json()["best"]["rank"]


def champions(env, **params):
    return env.client.get("/api/champions", params=params)


def toggle(env, headers, on_board):
    return env.client.patch("/api/account/board", headers=headers, json={"onBoard": on_board})


def stored(env):
    """Every run the database holds, whatever its board: a refused submission leaves none behind."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        return conn.execute("SELECT COUNT(*) FROM score_submissions").fetchone()[0]
    finally:
        conn.close()


# ---- submitting a score -----------------------------------------------------------------------------------------

def test_a_full_run_is_stored_with_the_counters_the_server_replayed(env):
    headers = env.login(ALICE)
    response = submit(env, headers, submission())
    assert response.status_code == 200, response.text
    saved = response.json()["score"]
    assert saved["itemId"] == "sunset" and saved["difficulty"] == "easy" and saved["speed"] == 1.0
    assert saved["score"] == 100 and saved["hits"] == len(SUNSET["notes"]) == saved["perfect"]
    assert (saved["miss"], saved["wrong"], saved["extra"]) == (0, 0, 0)
    assert saved["maxCombo"] == saved["hits"] and saved["total"] == len(SUNSET["notes"])
    assert saved["submittedAt"] == datetime.fromtimestamp(env.clock.now, timezone.utc).isoformat(timespec="seconds")


def test_the_stored_counters_are_the_replays_not_the_ones_the_client_claimed(env):
    body = submission()
    body["stats"] = {"score": 100, "hits": 1, "perfect": 0, "good": 0, "miss": len(SUNSET["notes"]) - 1,
                     "wrong": 0, "extra": 0, "maxCombo": 1, "total": len(SUNSET["notes"])}
    response = submit(env, env.login(ALICE), body)
    assert response.status_code == 200, response.text
    saved = response.json()["score"]
    assert saved["hits"] == saved["perfect"] == len(SUNSET["notes"]) and saved["miss"] == 0
    assert saved["maxCombo"] == len(SUNSET["notes"])


def test_a_claim_one_point_lower_than_the_replay_is_accepted_and_the_replay_is_kept(env):
    response = submit(env, env.login(ALICE), submission(score=99))
    assert response.status_code == 200, response.text
    assert response.json()["score"]["score"] == 100


@pytest.mark.parametrize("claimed", [0, 80, 98])
def test_a_claim_more_than_one_point_off_the_replay_is_refused(env, claimed):
    response = submit(env, env.login(ALICE), submission(score=claimed))
    assert response.status_code == 400 and error(response) == "score_mismatch"
    assert response.json()["error"]["message"] == "成绩核对未通过"
    assert entries(env, "sunset") == [] and stored(env) == 0


def test_a_chart_hash_the_service_does_not_know_is_refused(env):
    headers = env.login(ALICE)
    unknown = submit(env, headers, submission(chartHash="0" * 64))
    assert unknown.status_code == 400 and error(unknown) == "chart_mismatch"
    other_song = submit(env, headers, submission(chartHash=FUNKORAMA["hash"]))
    assert other_song.status_code == 400 and error(other_song) == "chart_mismatch"
    assert entries(env, "sunset") == [] and stored(env) == 0


def test_a_chart_that_does_not_exist_is_not_found(env):
    response = submit(env, env.login(ALICE), submission(item_id="nope"))
    assert response.status_code == 404 and error(response) == "chart_not_found"


def test_a_run_that_stops_before_sixty_percent_is_refused(env):
    headers = env.login(ALICE)
    early = submit(env, headers, submission(duration=SUNSET["duration"] * 0.59))
    assert early.status_code == 400 and error(early) == "too_short"
    assert submit(env, headers, submission(duration=SUNSET["duration"] * 0.61)).status_code == 200


def test_a_run_that_lasts_exactly_sixty_percent_of_the_chart_is_accepted(env):
    response = submit(env, env.login(ALICE), submission(duration=SUNSET["duration"] * 0.6))
    assert response.status_code == 200, response.text
    assert response.json()["score"]["score"] == 100


@pytest.mark.parametrize("item_id", ["tianwailaiwu", "full-tianwailaiwu"])
def test_the_unlicensed_demo_is_never_ranked(env, item_id):
    response = submit(env, env.login(ALICE), submission(item_id=item_id))
    assert response.status_code == 403 and error(response) == "item_not_ranked"
    assert board(env, item_id).json()["entries"] == []


def test_a_lesson_is_never_ranked(env):
    response = submit(env, env.login(ALICE), submission(item_id="pulse", chart=LESSON))
    assert response.status_code == 403 and error(response) == "item_not_ranked"
    assert board(env, "pulse").json()["entries"] == []


def test_submitting_a_score_needs_a_session(env):
    assert env.client.post("/api/scores", json=submission()).status_code == 401


@pytest.mark.parametrize("body", [
    submission(speed=0.5),
    submission(speed=True),
    submission(difficulty="hard"),
    submission(score=101),
    submission(score=99.5),
    submission(events="kick"),
    submission(events=[{"pad": "cowbell", "t": 1, "rating": "good"}]),
    {**submission(), "extra": 1},
])
def test_malformed_submissions_are_a_plain_400(env, body):
    response = submit(env, env.login(ALICE), body)
    assert response.status_code == 400 and error(response) in ("invalid_request", "invalid_score"), response.text
    assert entries(env, "sunset") == [] and stored(env) == 0


# ---- the public board -------------------------------------------------------------------------------------------

def test_the_public_board_answers_without_a_token_and_has_the_documented_shape(env):
    answer = board(env, "sunset")
    assert answer.status_code == 200
    body = answer.json()
    assert list(body) == ["period", "itemId", "difficulty", "speed", "updatedAt", "entries"]
    assert body["period"] == "all" and body["itemId"] == "sunset" and body["entries"] == []
    assert body["difficulty"] == "easy" and body["speed"] == 1.0
    assert body["updatedAt"] == datetime.fromtimestamp(env.clock.now, timezone.utc).isoformat(timespec="seconds")
    plain = env.client.get("/api/leaderboard/sunset").json()   # no key given: 进阶 (normal) at 1×
    assert (plain["period"], plain["difficulty"], plain["speed"]) == ("all", "normal", 1.0)

    headers = env.login(ALICE)
    assert submit(env, headers, submission()).status_code == 200
    entry = entries(env, "sunset")[0]
    assert list(entry) == ["rank", "userId", "nickname", "score", "hits", "maxCombo", "submittedAt"]
    assert entry["rank"] == 1 and entry["userId"] == env.user_id(headers) and entry["score"] == 100


def test_the_board_lists_each_player_once_with_their_best_run(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    for kept in (10, 18, 36):
        assert submit(env, alice, submission(kept=kept)).status_code == 200
        env.clock.advance(1)
    assert submit(env, bob, submission(kept=30)).status_code == 200
    answer = entries(env, "sunset")
    assert [(entry["rank"], entry["userId"], entry["score"], entry["hits"]) for entry in answer] == [
        (1, env.user_id(alice), 100, 36), (2, env.user_id(bob), 83, 30)]


def test_the_board_is_ordered_by_score_and_then_by_who_reached_it_first(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    assert submit(env, bob, submission()).status_code == 200
    assert submit(env, alice, submission(kept=18)).status_code == 200
    assert [entry["userId"] for entry in entries(env, "sunset")] == [env.user_id(bob), env.user_id(alice)]

    env.clock.advance(60)
    assert submit(env, alice, submission()).status_code == 200
    answer = entries(env, "sunset")
    assert [entry["userId"] for entry in answer] == [env.user_id(bob), env.user_id(alice)]
    assert [entry["score"] for entry in answer] == [100, 100]


def test_each_difficulty_and_speed_has_a_board_of_its_own(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    slow = CHARTS["sunset:normal:0.75"]
    fast = CHARTS["sunset:easy:1.25"]
    assert submit(env, alice, submission(difficulty="normal", speed=0.75, chart=slow)).status_code == 200
    assert submit(env, bob, submission(speed=1.25, chart=fast)).status_code == 200
    slow_board = board(env, "sunset", difficulty="normal", speed=0.75).json()
    assert (slow_board["difficulty"], slow_board["speed"]) == ("normal", 0.75)
    assert [entry["userId"] for entry in slow_board["entries"]] == [env.user_id(alice)]
    assert [entry["userId"] for entry in entries(env, "sunset", speed=1.25)] == [env.user_id(bob)]
    assert entries(env, "sunset") == [] and entries(env, "sunset", difficulty="normal") == []


@pytest.mark.parametrize("period", ["all", "week"])
def test_a_run_is_on_its_own_board_and_on_no_other(env, period):
    headers = env.login(ALICE)
    saved = submit(env, headers, submission()).json()["score"]   # 基础 at 1×
    for difficulty, speed in KEYS:
        own = (difficulty, speed) == ("easy", 1.0)
        found = entries(env, "sunset", period, difficulty, speed)
        assert [entry["score"] for entry in found] == ([100] if own else []), (difficulty, speed)
        mine = best(env, headers, "sunset", period, difficulty, speed).json()["best"]
        assert (mine["id"] if mine else None) == (saved["id"] if own else None), (difficulty, speed)


def test_a_full_song_is_ranked_at_every_speed(env):
    headers = env.login(ALICE)
    for speed in (0.75, 1.25):
        response = submit(env, headers, submission(item_id="full-funkorama", chart=FUNKORAMA, speed=speed))
        assert response.status_code == 200, response.text
        assert entries(env, "full-funkorama", speed=speed)[0]["score"] == 100
    assert entries(env, "full-funkorama") == []   # one chart for every speed, but still one board per speed


def test_the_weekly_board_only_holds_this_weeks_runs(env):
    headers = env.login(ALICE)
    assert submit(env, headers, submission()).status_code == 200
    assert len(entries(env, "sunset", "week")) == 1
    assert len(entries(env, "sunset", "all")) == 1

    env.clock.now = NEXT_MONDAY
    assert entries(env, "sunset", "week") == []
    assert len(entries(env, "sunset", "all")) == 1
    assert submit(env, headers, submission()).status_code == 200
    assert len(entries(env, "sunset", "week")) == 1


def test_a_score_from_sunday_night_is_not_on_the_new_weeks_board(env):
    headers = env.login(ALICE)
    assert monday_00_cst(NEXT_MONDAY - 1) == NEXT_MONDAY - 7 * 86400   # the Sunday before still belongs to last week
    assert monday_00_cst(NEXT_MONDAY) == NEXT_MONDAY                  # Monday 00:00 CST starts a new one
    env.clock.now = NEXT_MONDAY - 1
    assert submit(env, headers, submission()).status_code == 200
    assert len(entries(env, "sunset", "week")) == 1
    env.clock.now = NEXT_MONDAY
    assert entries(env, "sunset", "week") == []
    assert len(entries(env, "sunset", "all")) == 1


def test_a_period_that_is_not_week_or_all_is_refused(env):
    response = board(env, "sunset", "month")
    assert response.status_code == 400 and error(response) == "invalid_request"


@pytest.mark.parametrize("params", [{"difficulty": "hard"}, {"difficulty": ""}, {"speed": "0.5"}, {"speed": "fast"},
                                    {"speed": "nan"}, {"speed": ""}])
def test_a_difficulty_or_speed_without_a_board_is_refused(env, params):
    headers = env.login(ALICE)
    for path in ("/api/leaderboard/sunset", "/api/leaderboard/sunset/me", "/api/champions"):
        response = env.client.get(path, headers=headers, params=params)
        assert response.status_code == 400 and error(response) == "invalid_request", (path, response.text)


def test_the_service_checks_the_board_key_itself(env):
    for difficulty, speed in (("hard", 1.0), ("easy", 0.5), ("easy", True), ("easy", "1.0"), (None, 1.0)):
        with pytest.raises(Invalid):
            env.service.get_leaderboard("sunset", difficulty, speed)
        with pytest.raises(Invalid):
            env.service.get_champions(difficulty, speed)
    assert env.service.get_leaderboard("sunset", "easy", 1)["speed"] == 1.0


def test_an_unknown_song_has_an_empty_board(env):
    answer = board(env, "nope").json()
    assert answer["itemId"] == "nope" and answer["entries"] == []


def _players(env, count):
    """Accounts made straight in the database: signing in a hundred times would only slow the test down."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        ids = [conn.execute("INSERT INTO users (phone, nickname, created_at) VALUES (?, ?, 0)",
                            (f"1390000{index:04d}", f"鼓手{index}")).lastrowid for index in range(count)]
        conn.commit()
    finally:
        conn.close()
    return ids


def _scores(env, rows, item_id="sunset", difficulty="easy", speed=1.0):
    """Writes (user_id, score, submitted_at) runs straight into the database, as if each had been replayed."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        conn.executemany("INSERT INTO score_submissions (user_id, item_id, difficulty, speed, score, hits, perfect,"
                         " good_, miss, wrong, extra, max_combo, total, chart_hash, submitted_at)"
                         " VALUES (?, ?, ?, ?, ?, 36, 36, 0, 0, 0, 0, 36, 36, 'x', ?)",
                         [(user_id, item_id, difficulty, speed, score, at) for user_id, score, at in rows])
        conn.commit()
    finally:
        conn.close()


def test_the_board_takes_the_hundred_best_players_and_stops_there(env):
    players = _players(env, 120)
    _scores(env, [(user_id, index % 101, 1_800_000_000 + index) for index, user_id in enumerate(players)])
    answer = entries(env, "sunset")
    assert len(answer) == 100 and [entry["rank"] for entry in answer] == list(range(1, 101))
    assert [entry["score"] for entry in answer] == sorted((entry["score"] for entry in answer), reverse=True)
    assert answer[0]["score"] == 100 and len({entry["userId"] for entry in answer}) == 100


# ---- opting out -------------------------------------------------------------------------------------------------

def test_everyone_takes_part_until_they_turn_their_board_off(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    assert env.client.get("/api/account", headers=bob).json()["user"]["onBoard"] is True
    assert submit(env, alice, submission()).status_code == 200
    assert submit(env, bob, submission()).status_code == 200
    assert len(entries(env, "sunset")) == 2

    hidden = toggle(env, bob, False)
    assert hidden.status_code == 200 and hidden.json()["user"]["onBoard"] is False
    assert env.client.get("/api/account", headers=bob).json()["user"]["onBoard"] is False
    assert [entry["userId"] for entry in entries(env, "sunset")] == [env.user_id(alice)]
    assert best(env, bob, "sunset").json()["best"]["score"] == 100   # the player still sees their own best

    shown = toggle(env, bob, True)
    assert shown.status_code == 200 and shown.json()["user"]["onBoard"] is True
    assert len(entries(env, "sunset")) == 2


@pytest.mark.parametrize("body", [{"onBoard": "no"}, {"onBoard": 0}, {}, {"onBoard": True, "extra": 1}])
def test_toggle_board_needs_a_real_boolean(env, body):
    headers = env.login(ALICE)
    response = env.client.patch("/api/account/board", headers=headers, json=body)
    assert response.status_code == 400, body
    assert env.client.get("/api/account", headers=headers).json()["user"]["onBoard"] is True


def test_toggle_board_needs_a_session(env):
    assert env.client.patch("/api/account/board", json={"onBoard": False}).status_code == 401


# ---- my best ----------------------------------------------------------------------------------------------------

def test_my_best_is_the_players_own_best_on_that_board_and_follows_the_period(env):
    headers = env.login(ALICE)
    assert env.client.get("/api/leaderboard/sunset/me").status_code == 401
    assert best(env, headers, "sunset").json() == {"best": None}

    first = submit(env, headers, submission(kept=18)).json()["score"]
    slow = CHARTS["sunset:normal:0.75"]
    assert submit(env, headers, submission(difficulty="normal", speed=0.75, chart=slow)).status_code == 200
    answer = best(env, headers, "sunset", difficulty="normal", speed=0.75).json()["best"]
    assert list(answer) == ["id", "score", "hits", "maxCombo", "difficulty", "speed", "submittedAt", "rank"]
    assert answer["score"] == 100 and answer["hits"] == len(slow["notes"])
    assert answer["difficulty"] == "normal" and answer["speed"] == 0.75 and answer["rank"] == 1
    basic = best(env, headers, "sunset").json()["best"]   # 基础 at 1× keeps its own, lower best
    assert (basic["id"], basic["score"], basic["difficulty"], basic["speed"]) == (first["id"], 50, "easy", 1.0)
    assert len(entries(env, "sunset", "week")) == 1

    env.clock.now = NEXT_MONDAY
    assert best(env, headers, "sunset", "week", "normal", 0.75).json() == {"best": None}
    assert best(env, headers, "sunset", difficulty="normal", speed=0.75).json()["best"]["score"] == 100


def test_my_rank_is_where_my_best_run_stands_on_that_board(env):
    alice, bob, carol = env.login(ALICE), env.login(BOB), env.login(CAROL)
    ids = {}
    for name, headers, kept in (("alice", alice, 30), ("bob", bob, 36), ("carol", carol, 18)):
        ids[name] = submit(env, headers, submission(kept=kept)).json()["score"]["id"]
        env.clock.advance(1)
    assert rank(env, bob) == 1                       # 100
    middle = best(env, alice, "sunset").json()["best"]
    assert (middle["id"], middle["score"], middle["rank"]) == (ids["alice"], 83, 2)
    assert rank(env, carol) == 3                     # 50

    env.clock.advance(60)
    better = submit(env, carol, submission()).json()["score"]   # 100 as well, but after bob
    mine = best(env, carol, "sunset").json()["best"]
    assert (mine["id"], mine["score"], mine["rank"]) == (better["id"], 100, 2)
    assert rank(env, alice) == 3
    assert [entry["userId"] for entry in entries(env, "sunset")] == [env.user_id(h) for h in (bob, carol, alice)]
    assert rank(env, alice, period="week") == 3 and best(env, alice, "sunset", speed=1.25).json() == {"best": None}


def test_my_rank_counts_everyone_on_the_board_not_only_the_hundred_shown(env):
    players = _players(env, 120)
    _scores(env, [(user_id, 50, 1_800_000_000 + index) for index, user_id in enumerate(players)])   # one score, in turn
    late = env.login("13900000109")   # the 110th to reach it
    assert env.user_id(late) == players[109] and players[109] not in [entry["userId"] for entry in entries(env, "sunset")]
    assert rank(env, late) == 110


def test_my_rank_is_none_while_i_am_off_the_public_board(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    assert submit(env, alice, submission(kept=18)).status_code == 200
    assert submit(env, bob, submission()).status_code == 200
    assert rank(env, alice) == 2

    assert toggle(env, bob, False).status_code == 200
    hidden = best(env, bob, "sunset").json()["best"]
    assert hidden["score"] == 100 and hidden["rank"] is None   # still their own best, on no public board
    assert rank(env, alice) == 1                               # and everyone behind moves up
    assert toggle(env, bob, True).status_code == 200
    assert (rank(env, bob), rank(env, alice)) == (1, 2)


# ---- champions --------------------------------------------------------------------------------------------------

T = 1_800_000_000   # this week (the clock starts on Friday)


def test_the_champions_are_the_top_player_of_each_song_on_that_board(env):
    alice, bob, carol = env.login(ALICE), env.login(BOB), env.login(CAROL)
    a, b, c = (env.user_id(headers) for headers in (alice, bob, carol))
    _scores(env, [(a, 90, T), (a, 95, T + 1), (b, 95, T + 2), (b, 60, T + 3)])   # a tie at 95: alice was first
    _scores(env, [(b, 70, T), (c, 80, T + 1), (c, 75, T + 2)], item_id="pulse")
    _scores(env, [(b, 100, T)], item_id="pulse", difficulty="normal")            # other boards never count
    _scores(env, [(b, 100, T)], item_id="pulse", speed=1.25)
    _scores(env, [(a, 100, T)], item_id="full-funkorama", difficulty="normal")   # only played on another board
    _scores(env, [(a, 100, T)], item_id="tianwailaiwu")                          # never ranked
    answer = champions(env, difficulty="easy", speed=1.0)
    assert answer.status_code == 200
    assert answer.json() == {"period": "all", "difficulty": "easy", "speed": 1.0, "champions": [
        {"itemId": "pulse", "userId": c, "nickname": "鼓手0003", "score": 80},
        {"itemId": "sunset", "userId": a, "nickname": "鼓手0001", "score": 95}]}
    normal = champions(env, difficulty="normal").json()
    assert [(row["itemId"], row["userId"], row["score"]) for row in normal["champions"]] == [
        ("full-funkorama", a, 100), ("pulse", b, 100)]
    assert [row["itemId"] for row in champions(env, difficulty="easy", speed=1.25).json()["champions"]] == ["pulse"]


def test_the_covers_default_to_basic_at_normal_speed_and_follow_the_period(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    a, b = env.user_id(alice), env.user_id(bob)
    _scores(env, [(a, 100, NEXT_MONDAY - 14 * 86400), (b, 70, T)])   # alice's 100 was last week
    answer = champions(env).json()   # no key given: 基础 (easy) at 1×, the all-time board
    assert (answer["period"], answer["difficulty"], answer["speed"]) == ("all", "easy", 1.0)
    assert [(row["userId"], row["score"]) for row in answer["champions"]] == [(a, 100)]
    assert [(row["userId"], row["score"]) for row in champions(env, period="week").json()["champions"]] == [(b, 70)]


def test_players_off_the_public_board_are_never_champions(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    a, b = env.user_id(alice), env.user_id(bob)
    assert submit(env, alice, submission()).status_code == 200            # 100
    assert submit(env, bob, submission(kept=18)).status_code == 200       # 50
    assert [row["userId"] for row in champions(env).json()["champions"]] == [a]
    assert toggle(env, alice, False).status_code == 200
    assert [(row["userId"], row["score"]) for row in champions(env).json()["champions"]] == [(b, 50)]
    conn = sqlite3.connect(env.settings.db_path)
    try:
        conn.execute("UPDATE users SET status = 'disabled' WHERE id = ?", (b,))
        conn.commit()
    finally:
        conn.close()
    assert champions(env).json()["champions"] == []   # one opted out, one disabled: nobody left for the cover
