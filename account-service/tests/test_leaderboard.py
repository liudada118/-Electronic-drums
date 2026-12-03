"""排行榜：service 重新判定每次成绩；公开榜每人只留最好的一次，分周榜和总榜。"""
import json
import math
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest
from conftest import ALICE, BOB

from account_service.service import monday_00_cst

CHARTS = json.loads((Path(__file__).resolve().parent.parent / "charts" / "all_charts.json").read_text(encoding="utf-8"))
SUNSET = CHARTS["sunset:easy:1.0"]           # a short song: one chart for each speed
FUNKORAMA = CHARTS["full-funkorama:easy"]    # a full song: speed only changes the playback
LESSON = CHARTS["lesson-pulse:easy:1.0"]     # a lesson: it never appears on a board
NEXT_MONDAY = 1_800_201_600                  # 2027-01-18 00:00 CST; the test clock starts on Friday the 15th, 16:00 CST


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


def board(env, item_id, period="all"):
    return env.client.get(f"/api/leaderboard/{item_id}", params={"period": period})


def entries(env, item_id, period="all"):
    return board(env, item_id, period).json()["entries"]


def best(env, headers, item_id, period="all"):
    return env.client.get(f"/api/leaderboard/{item_id}/me", headers=headers, params={"period": period})


def toggle(env, headers, on_board):
    return env.client.patch("/api/account/board", headers=headers, json={"onBoard": on_board})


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
    assert entries(env, "sunset") == []


def test_a_chart_hash_the_service_does_not_know_is_refused(env):
    headers = env.login(ALICE)
    unknown = submit(env, headers, submission(chartHash="0" * 64))
    assert unknown.status_code == 400 and error(unknown) == "chart_mismatch"
    other_song = submit(env, headers, submission(chartHash=FUNKORAMA["hash"]))
    assert other_song.status_code == 400 and error(other_song) == "chart_mismatch"
    assert entries(env, "sunset") == []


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
    assert entries(env, "sunset") == []


# ---- the public board -------------------------------------------------------------------------------------------

def test_the_public_board_answers_without_a_token_and_has_the_documented_shape(env):
    answer = board(env, "sunset")
    assert answer.status_code == 200
    body = answer.json()
    assert list(body) == ["period", "itemId", "updatedAt", "entries"]
    assert body["period"] == "all" and body["itemId"] == "sunset" and body["entries"] == []
    assert body["updatedAt"] == datetime.fromtimestamp(env.clock.now, timezone.utc).isoformat(timespec="seconds")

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


def test_all_speeds_and_difficulties_share_one_board_per_song(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    slow = CHARTS["sunset:normal:0.75"]
    fast = CHARTS["sunset:easy:1.25"]
    assert submit(env, alice, submission(difficulty="normal", speed=0.75, chart=slow)).status_code == 200
    assert submit(env, bob, submission(speed=1.25, chart=fast)).status_code == 200
    answer = entries(env, "sunset")
    assert len(answer) == 2 and {entry["userId"] for entry in answer} == {env.user_id(alice), env.user_id(bob)}


def test_a_full_song_is_ranked_at_every_speed(env):
    headers = env.login(ALICE)
    for speed in (0.75, 1.25):
        response = submit(env, headers, submission(item_id="full-funkorama", chart=FUNKORAMA, speed=speed))
        assert response.status_code == 200, response.text
    assert entries(env, "full-funkorama")[0]["score"] == 100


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


def _scores(env, rows):
    """Writes (user_id, score, submitted_at) runs straight into the database, as if each had been replayed."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        conn.executemany("INSERT INTO score_submissions (user_id, item_id, difficulty, speed, score, hits, perfect,"
                         " good_, miss, wrong, extra, max_combo, total, chart_hash, submitted_at)"
                         " VALUES (?, 'sunset', 'easy', 1, ?, 36, 36, 0, 0, 0, 0, 36, 36, 'x', ?)", rows)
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

def test_my_best_is_the_players_own_best_and_follows_the_period(env):
    headers = env.login(ALICE)
    assert env.client.get("/api/leaderboard/sunset/me").status_code == 401
    assert best(env, headers, "sunset").json() == {"best": None}

    assert submit(env, headers, submission(kept=18)).status_code == 200
    slow = CHARTS["sunset:normal:0.75"]
    assert submit(env, headers, submission(difficulty="normal", speed=0.75, chart=slow)).status_code == 200
    answer = best(env, headers, "sunset").json()["best"]
    assert list(answer) == ["score", "hits", "maxCombo", "difficulty", "speed", "submittedAt"]
    assert answer["score"] == 100 and answer["hits"] == len(slow["notes"])
    assert answer["difficulty"] == "normal" and answer["speed"] == 0.75
    assert len(entries(env, "sunset", "week")) == 1

    env.clock.now = NEXT_MONDAY
    assert best(env, headers, "sunset", "week").json() == {"best": None}
    assert best(env, headers, "sunset").json()["best"]["score"] == 100
