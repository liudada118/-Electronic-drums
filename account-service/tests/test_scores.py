"""成绩提交、排行榜与圈子。成绩由服务端按同一套判定重新计算，客户端只报告敲击。"""
import math
import sqlite3
from datetime import datetime, timezone

import pytest
from conftest import ALICE, BOB

from account_service import judge, validation
from account_service.service import monday_00_cst

SUNSET = judge.get_chart("sunset", "easy", 1.0)   # a short song: a chart for each speed
FUNKORAMA = judge.get_chart("full-funkorama", "easy", 1.0)   # a full song: one chart, speed is only playback


def error(response):
    return response.json()["error"]["code"]


def _pad(times):
    """Strikes as the page records them. The rating is the page's own view; the service judges again anyway."""
    return [{"pad": pad, "t": time, "rating": "perfect", "deltaMs": 0, "noteId": None} for pad, time in times]


def full_run(chart):
    return _pad((note["pad"], note["time"]) for note in chart["notes"])


def js_round(value):
    return math.floor(value + 0.5)   # Math.round


def partial(chart, kept):
    """A run that strikes the first `kept` notes and leaves the rest, with the counters the page shows for it."""
    total = len(chart["notes"])
    return full_run(chart)[:kept], {"score": js_round(100 * kept / total), "hits": kept, "miss": total - kept,
                                    "maxCombo": kept}


def submission(item_id, difficulty, speed, chart, events=None, score=100, duration=None, stats=None, **extra):
    events = full_run(chart) if events is None else events
    counters = {"score": score, "hits": len(events), "perfect": 0, "good": 0, "miss": 0, "wrong": 0, "extra": 0,
                "maxCombo": len(events), "total": len(chart["notes"])}
    counters.update(stats or {})
    body = {"itemId": item_id, "difficulty": difficulty, "speed": speed, "chartHash": chart["hash"],
            "events": events, "stats": counters,
            "duration": chart["duration"] if duration is None else duration}
    body.update(extra)
    return body


def submit(env, headers, body):
    return env.client.post("/api/scores", headers=headers, json=body)


# Every song has a board per difficulty and speed. The runs below are easy at 1× unless a test says otherwise.
EASY = {"difficulty": "easy", "speed": 1.0}


def board(env, item_id, period="all", difficulty="easy", speed=1.0):
    return env.client.get(f"/api/leaderboard/{item_id}",
                          params={"period": period, "difficulty": difficulty, "speed": speed})


def entries(response):
    return response.json()["entries"]


def stored_runs(env):
    """Every run in the database, on any board: a refused submission leaves none."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        return conn.execute("SELECT COUNT(*) FROM score_submissions").fetchone()[0]
    finally:
        conn.close()


# ---- the judge itself -------------------------------------------------------------------------------------------

def test_the_charts_are_the_ones_the_app_exports():
    assert SUNSET is not None and FUNKORAMA is not None
    assert judge.get_chart("sunset", "easy", 0.75)["duration"] > SUNSET["duration"]  # slower, longer
    assert judge.get_chart("sunset", "easy", 0.5) is None            # only the three speeds exist
    assert judge.get_chart("tianwailaiwu", "easy", 1.0) is None
    assert judge.get_chart("full-tianwailaiwu", "easy", 1.0) is None  # the page prefixes a full song
    assert judge.get_chart("full-funkorama", "easy", 0.75) is FUNKORAMA  # full songs ignore speed
    assert judge.get_chart("nope", "easy", 1.0) is None
    assert judge.get_lesson_chart("pulse", "easy", 1.0)["isLesson"] is True
    assert judge.get_lesson_chart("pulse", "easy", 1.0) is not judge.get_chart("pulse", "easy", 1.0)


def test_a_perfect_run_scores_full_marks():
    result = judge.rejudge(SUNSET, full_run(SUNSET), 1.0, "sunset")
    assert result["score"] == 100 and result["hits"] == len(SUNSET["notes"]) and result["maxCombo"] == result["hits"]
    assert (result["miss"], result["wrong"], result["extra"]) == (0, 0, 0)
    assert result["perfect"] + result["good"] == result["hits"] and result["total"] == len(SUNSET["notes"])


def test_an_empty_run_is_all_misses():
    result = judge.rejudge(SUNSET, [], 1.0, "sunset")
    assert result["score"] == 0 and result["miss"] == len(SUNSET["notes"]) and result["hits"] == 0


def chart_of(*notes):
    return {"notes": [{"id": f"n{index}", "pad": pad, "time": time} for index, (pad, time) in enumerate(notes)],
            "duration": 10.0}


FIVE = chart_of(("kick", 1.0), ("snare", 2.0), ("hat", 3.0), ("kick", 4.0), ("snare", 5.0))


def test_hits_wrong_zones_extras_and_misses_are_told_apart():
    # Perfect on time, good 100 ms late, the kick where the hat was due, a kick with nothing near, then nothing.
    result = judge.rejudge(FIVE, _pad([("kick", 1.0), ("snare", 2.1), ("kick", 3.0), ("kick", 3.5)]), 1.0, "sunset")
    assert (result["perfect"], result["good"], result["wrong"], result["extra"], result["miss"]) == (1, 1, 1, 1, 2)
    assert result["hits"] == 2 and result["maxCombo"] == 2 and result["total"] == 5
    assert result["score"] == js_round(100 * 2 / (5 + 1))  # an extra strike counts against the score, as on the page


def test_the_score_rounds_halves_up_like_the_page():
    chart = chart_of(*(("kick", float(index)) for index in range(8)))
    assert judge.rejudge(chart, _pad(("kick", float(index)) for index in range(5)), 1.0, "sunset")["score"] == 63  # 62.5


def test_the_hash_is_the_one_the_page_computes():
    for chart in judge.CHARTS_BY_KEY.values():
        assert judge.chart_hash(chart["notes"]) == chart["hash"]


def test_a_note_the_clock_has_passed_stays_missed():
    chart = chart_of(("kick", 1.0), ("kick", 2.0))
    # The second strike comes with an earlier time than the first: the first note was already missed by then,
    # and sending the strikes out of order does not bring it back.
    result = judge.rejudge(chart, _pad([("kick", 1.9), ("kick", 1.0)]), 1.0, "sunset")
    assert (result["good"], result["miss"], result["extra"]) == (1, 1, 1)


def test_the_windows_follow_the_speed_of_a_full_song_only():
    first = FUNKORAMA["notes"][0]

    def rating(item_id, chart, offset, speed):
        result = judge.rejudge(chart, _pad([(chart["notes"][0]["pad"], chart["notes"][0]["time"] + offset)]), speed, item_id)
        return next(name for name in ("perfect", "good", "wrong", "extra") if result[name])

    assert first["time"] > 1 and FUNKORAMA["notes"][1]["time"] - first["time"] > 0.5  # nothing else nearby
    # A full song plays its recording slower or faster: the windows are 75 / 150 ms of real time.
    assert rating("full-funkorama", FUNKORAMA, 0.06, 1.0) == "perfect"
    assert rating("full-funkorama", FUNKORAMA, 0.06, 0.75) == "good"
    assert rating("full-funkorama", FUNKORAMA, 0.13, 1.0) == "good"
    assert rating("full-funkorama", FUNKORAMA, 0.13, 0.75) == "extra"
    assert rating("full-funkorama", FUNKORAMA, 0.17, 1.25) == "good"
    # A short song's chart was built at the slower tempo already: its windows stay 75 / 150 ms of its own clock.
    slow = judge.get_chart("sunset", "easy", 0.75)
    assert rating("sunset", slow, 0.06, 0.75) == "perfect"
    assert rating("sunset", slow, 0.13, 0.75) == "good"


def test_each_strike_takes_the_nearest_pending_note():
    chart = chart_of(("kick", 1.0), ("kick", 1.1))
    result = judge.rejudge(chart, _pad([("kick", 1.05), ("kick", 1.05)]), 1.0, "sunset")
    assert (result["hits"], result["miss"], result["extra"]) == (2, 0, 0)  # a note is used once
    # A strike with no usable time is an extra, as in engine.js; it still breaks the streak.
    result = judge.rejudge(chart, _pad([("kick", 1.0), ("kick", None)]), 1.0, "sunset")
    assert (result["hits"], result["extra"], result["maxCombo"]) == (1, 1, 1)


def test_a_chart_that_is_not_there_is_answered_before_the_replay(env):
    response = submit(env, env.login(ALICE), submission("sunset", "easy", 1.0, SUNSET, chartHash="0" * 64))
    assert response.status_code == 400 and error(response) == "chart_mismatch"
    unknown = {**submission("sunset", "easy", 1.0, SUNSET), "itemId": "nope"}
    response = submit(env, env.login(ALICE), unknown)
    assert response.status_code == 404 and error(response) == "chart_not_found"


# ---- submitting a score -----------------------------------------------------------------------------------------

def test_a_verified_score_is_stored_with_the_server_judgment(env):
    headers = env.login(ALICE)
    body = submission("sunset", "easy", 1.0, SUNSET)
    response = submit(env, headers, body)
    assert response.status_code == 200, response.text
    saved = response.json()["score"]
    assert saved["score"] == 100 and saved["itemId"] == "sunset" and saved["difficulty"] == "easy"
    assert saved["speed"] == 1.0 and saved["hits"] == len(SUNSET["notes"]) and saved["submittedAt"]
    conn = sqlite3.connect(env.settings.db_path)
    try:
        row = conn.execute("SELECT item_id, score, difficulty, speed, chart_hash FROM score_submissions").fetchone()
    finally:
        conn.close()
    assert row == ("sunset", 100, "easy", 1.0, SUNSET["hash"])


def test_a_piano_song_is_ranked_like_a_drum_song(env):
    # The mat's piano side: its strikes name keys, and its charts are exported at the same three speeds.
    chart = judge.get_chart("piano-twinkle", "easy", 1.0)
    assert chart is not None and judge.get_chart("piano-twinkle", "normal", 1.25) is not None
    assert {note["pad"] for note in chart["notes"]} <= set(validation.PIANO_KEYS)
    response = submit(env, env.login(ALICE), submission("piano-twinkle", "easy", 1.0, chart))
    assert response.status_code == 200, response.text
    assert response.json()["score"]["score"] == 100
    assert [entry["score"] for entry in entries(board(env, "piano-twinkle"))] == [100]
    # a drum strike on a piano chart finds no key of its own
    drums = [{**event, "pad": "kick"} for event in full_run(chart)]
    assert judge.rejudge(chart, validation.score_submission(submission("piano-twinkle", "easy", 1.0, chart, events=drums))["events"],
                         1.0, "piano-twinkle")["hits"] == 0


@pytest.mark.parametrize("claimed", [0, 80, 98])
def test_a_score_the_replay_does_not_confirm_is_refused(env, claimed):
    response = submit(env, env.login(ALICE), submission("sunset", "easy", 1.0, SUNSET, score=claimed))
    assert response.status_code == 400 and error(response) == "score_mismatch"
    assert response.json()["error"]["message"] == "成绩核对未通过"
    assert entries(board(env, "sunset")) == [] and stored_runs(env) == 0


def test_one_point_of_slack_is_allowed_and_the_replay_is_what_is_kept(env):
    response = submit(env, env.login(ALICE), submission("sunset", "easy", 1.0, SUNSET, score=99))
    assert response.status_code == 200 and response.json()["score"]["score"] == 100


def test_strikes_that_do_not_add_up_to_the_claim_are_refused(env):
    # The counters say 100, but the strikes sent hit only half the notes.
    events, _stats = partial(SUNSET, len(SUNSET["notes"]) // 2)
    response = submit(env, env.login(ALICE), submission("sunset", "easy", 1.0, SUNSET, events=events, score=100))
    assert response.status_code == 400 and error(response) == "score_mismatch"


def test_a_run_that_stops_early_is_refused(env):
    headers = env.login(ALICE)
    body = submission("sunset", "easy", 1.0, SUNSET, duration=SUNSET["duration"] * 0.59)
    response = submit(env, headers, body)
    assert response.status_code == 400 and error(response) == "too_short"
    assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET, duration=SUNSET["duration"] * 0.61)).status_code == 200


@pytest.mark.parametrize("item", ["tianwailaiwu", "full-tianwailaiwu", "alternating", "groove"])
def test_the_unlicensed_demo_and_the_lessons_stay_off_the_board(env, item):
    lesson = judge.get_lesson_chart(item, "easy", 1.0)
    response = submit(env, env.login(ALICE), submission(item, "easy", 1.0, lesson or SUNSET))
    assert response.status_code == 403 and error(response) == "item_not_ranked"
    assert board(env, item).json()["entries"] == []


def test_a_lesson_and_a_song_that_share_an_id_are_told_apart_by_their_chart(env):
    # 'pulse' is a song and a lesson: the lesson's chart is refused, the song's chart is ranked.
    headers = env.login(ALICE)
    lesson = judge.get_lesson_chart("pulse", "easy", 1.0)
    refused = submit(env, headers, submission("pulse", "easy", 1.0, lesson))
    assert refused.status_code == 403 and error(refused) == "item_not_ranked"
    song = judge.get_chart("pulse", "easy", 1.0)
    assert submit(env, headers, submission("pulse", "easy", 1.0, song)).status_code == 200


def test_submitting_needs_a_session(env):
    assert env.client.post("/api/scores", json=submission("sunset", "easy", 1.0, SUNSET)).status_code == 401


@pytest.mark.parametrize("body", [
    {},
    {"itemId": "sunset"},
    {**submission("sunset", "easy", 1.0, SUNSET), "difficulty": "hard"},
    {**submission("sunset", "easy", 1.0, SUNSET), "speed": 0.5},
    {**submission("sunset", "easy", 1.0, SUNSET), "chartHash": "x" * 64},
    {**submission("sunset", "easy", 1.0, SUNSET), "itemId": "../../etc"},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "cowbell", "t": 1, "rating": "good"}]},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "kick", "t": -1, "rating": "good"}]},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "kick", "t": 1, "rating": "bogus"}]},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "kick", "t": 1, "rating": "good", "deltaMs": 9000}]},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "kick", "t": 1, "rating": "good", "noteId": "a b"}]},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": [{"pad": "kick", "t": 1, "rating": "good"}] * 2001},
    {**submission("sunset", "easy", 1.0, SUNSET), "duration": -1},
    {**submission("sunset", "easy", 1.0, SUNSET), "stats": {"score": 100, "hits": "all"}},
    {**submission("sunset", "easy", 1.0, SUNSET), "stats": {"maxCombo": 10001}},
    submission("sunset", "easy", 1.0, SUNSET, score=101),
    submission("sunset", "easy", 1.0, SUNSET, score=99.5),
    submission("sunset", "easy", 1.0, SUNSET, stats={"hits": -1}),
    {**submission("sunset", "easy", 1.0, SUNSET), "speed": True},
    {**submission("sunset", "easy", 1.0, SUNSET), "events": "kick"},
    {**submission("sunset", "easy", 1.0, SUNSET), "extra": 1},
])
def test_malformed_submissions_are_rejected(env, body):
    response = submit(env, env.login(ALICE), body)
    assert response.status_code == 400 and error(response) in ("invalid_request", "invalid_score"), response.text
    assert env.client.get("/api/leaderboard/sunset", params=EASY).json()["entries"] == [] and stored_runs(env) == 0


def test_the_events_may_be_a_fraction_of_the_notes(env):
    # Only the first ten notes are struck: the service works out the misses itself.
    events, stats = partial(SUNSET, 10)
    response = submit(env, env.login(ALICE), submission("sunset", "easy", 1.0, SUNSET, events=events, stats=stats))
    assert response.status_code == 200, response.text
    assert response.json()["score"]["miss"] == len(SUNSET["notes"]) - 10


# ---- the public board -------------------------------------------------------------------------------------------

def test_the_board_ranks_each_person_by_their_best_score(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    env.client.patch("/api/account", headers=alice, json={"nickname": "阿丽丝"})
    for headers, kept in ((alice, 10), (bob, 18), (alice, len(SUNSET["notes"])), (bob, 12)):
        events, stats = partial(SUNSET, kept)
        assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET, events=events, stats=stats)).status_code == 200
        env.clock.advance(5)

    answer = board(env, "sunset").json()
    assert answer["itemId"] == "sunset" and answer["period"] == "all" and answer["updatedAt"]
    assert answer["difficulty"] == "easy" and answer["speed"] == 1.0
    assert [(entry["rank"], entry["userId"], entry["nickname"], entry["score"], entry["hits"]) for entry in answer["entries"]] == [
        (1, env.user_id(alice), "阿丽丝", 100, 36), (2, env.user_id(bob), "鼓手" + BOB[-4:], 50, 18)]
    assert list(answer["entries"][0]) == ["rank", "userId", "nickname", "score", "hits", "maxCombo", "submittedAt"]


def test_speeds_and_difficulties_each_have_their_own_board(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    slow = judge.get_chart("sunset", "normal", 0.75)
    assert submit(env, alice, submission("sunset", "normal", 0.75, slow)).status_code == 200
    assert submit(env, bob, submission("sunset", "easy", 1.25, judge.get_chart("sunset", "easy", 1.25))).status_code == 200
    assert [entry["userId"] for entry in entries(board(env, "sunset", difficulty="normal", speed=0.75))] == [env.user_id(alice)]
    assert [entry["userId"] for entry in entries(board(env, "sunset", speed=1.25))] == [env.user_id(bob)]
    assert entries(board(env, "sunset")) == [] and entries(board(env, "sunset", speed=0.75)) == []


def test_a_full_song_is_ranked_at_any_speed(env):
    headers = env.login(ALICE)
    response = submit(env, headers, submission("full-funkorama", "easy", 1.25, FUNKORAMA))
    assert response.status_code == 200, response.text
    assert entries(board(env, "full-funkorama", speed=1.25))[0]["score"] == 100
    assert entries(board(env, "full-funkorama")) == []   # the same chart, but the 1.25× board only


def test_the_same_score_is_ranked_by_who_reached_it_first(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    assert submit(env, bob, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    env.clock.advance(60)
    assert submit(env, alice, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    assert [entry["userId"] for entry in entries(board(env, "sunset"))] == [env.user_id(bob), env.user_id(alice)]


def test_an_account_that_is_deleted_leaves_the_board(env):
    headers = env.login(ALICE)
    assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    code = env.account_code(headers, "delete", ALICE)
    assert env.client.post("/api/account/delete", headers=headers, json={"code": code}).status_code == 200
    assert entries(board(env, "sunset")) == []


def test_the_board_is_public_but_hides_people_who_opted_out(env):
    alice, bob = env.login(ALICE), env.login(BOB)
    assert submit(env, alice, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    assert submit(env, bob, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    assert len(entries(board(env, "sunset"))) == 2  # no token needed
    hidden = env.client.patch("/api/account/board", headers=bob, json={"onBoard": False})
    assert hidden.status_code == 200 and hidden.json()["user"]["onBoard"] is False
    assert env.client.get("/api/account", headers=bob).json()["user"]["onBoard"] is False
    assert [entry["userId"] for entry in entries(board(env, "sunset"))] == [env.user_id(alice)]
    assert env.client.patch("/api/account/board", headers=bob, json={"onBoard": True}).status_code == 200
    assert len(entries(board(env, "sunset"))) == 2
    me = env.client.get("/api/leaderboard/sunset/me", headers=bob, params=EASY).json()["best"]
    assert me["score"] == 100  # the player still sees their own best
    assert env.client.patch("/api/account/board", json={"onBoard": False}).status_code == 401
    assert env.client.patch("/api/account/board", headers=alice, json={"onBoard": "no"}).status_code == 400


def test_my_best_and_the_empty_board(env):
    headers = env.login(ALICE)
    assert env.client.get("/api/leaderboard/sunset/me", headers=headers, params=EASY).json() == {"best": None}
    board_answer = board(env, "moon").json()
    assert board_answer == {"period": "all", "itemId": "moon", "difficulty": "easy", "speed": 1.0,
                            "updatedAt": board_answer["updatedAt"], "entries": []}
    assert datetime.fromisoformat(board_answer["updatedAt"]).timestamp() == env.clock.now  # when the answer was made
    saved = submit(env, headers, submission("sunset", "easy", 1.0, SUNSET))
    assert saved.status_code == 200
    best = env.client.get("/api/leaderboard/sunset/me", headers=headers, params=EASY).json()["best"]
    assert list(best) == ["id", "score", "hits", "maxCombo", "difficulty", "speed", "submittedAt", "rank"]
    assert best["score"] == 100 and best["difficulty"] == "easy" and best["speed"] == 1.0
    assert best["id"] == saved.json()["score"]["id"] and best["rank"] == 1
    assert env.client.get("/api/leaderboard/sunset/me").status_code == 401


NEXT_MONDAY = 1_800_201_600   # 2027-01-18 00:00 CST; the test clock starts on Friday 2027-01-15, 16:00 CST


def test_the_week_starts_on_monday_at_midnight_china_time(env):
    alice = env.login(ALICE)
    assert submit(env, alice, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    week = board(env, "sunset", "week").json()
    assert week["period"] == "week" and len(week["entries"]) == 1
    assert monday_00_cst(env.clock.now) == NEXT_MONDAY - 7 * 86400
    assert datetime.fromtimestamp(NEXT_MONDAY, timezone.utc).isoformat() == "2027-01-17T16:00:00+00:00"
    env.clock.now = NEXT_MONDAY - 1
    assert len(board(env, "sunset", "week").json()["entries"]) == 1   # Sunday 23:59:59: still this week
    env.clock.now = NEXT_MONDAY
    assert board(env, "sunset", "week").json()["entries"] == []        # a new week, a clean board
    assert len(board(env, "sunset", "all").json()["entries"]) == 1     # the all-time board keeps it
    me = env.client.get("/api/leaderboard/sunset/me", headers=alice, params={"period": "week", **EASY}).json()
    assert me == {"best": None}
    assert env.client.get("/api/leaderboard/sunset/me", headers=alice, params=EASY).json()["best"]["score"] == 100


def test_a_score_from_last_sunday_night_is_not_on_this_weeks_board(env):
    headers = env.login(ALICE)
    env.clock.now = NEXT_MONDAY - 1
    assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    assert len(board(env, "sunset", "week").json()["entries"]) == 1
    env.clock.advance(1)
    assert board(env, "sunset", "week").json()["entries"] == []
    assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET, score=99)).status_code == 200
    assert len(board(env, "sunset", "week").json()["entries"]) == 1


def test_a_period_that_is_not_week_or_all_is_refused(env):
    assert board(env, "sunset", "month").status_code == 400


def test_an_unknown_song_has_an_empty_board(env):
    assert board(env, "nope").json()["entries"] == []
    assert board(env, "tianwailaiwu").json()["entries"] == []


def _scores(env, rows):
    """Writes (user_id, score, submitted_at) runs straight into the database, as if each had been replayed."""
    conn = sqlite3.connect(env.settings.db_path)
    try:
        conn.executemany("INSERT INTO score_submissions (user_id, item_id, difficulty, speed, score, hits, perfect, good_,"
                         " miss, wrong, extra, max_combo, total, chart_hash, submitted_at)"
                         " VALUES (?, 'sunset', 'easy', 1, ?, 36, 36, 0, 0, 0, 0, 36, 36, 'x', ?)", rows)
        conn.commit()
    finally:
        conn.close()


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


def test_the_board_shows_one_line_per_person(env):
    headers = env.login(ALICE)
    user_id = env.user_id(headers)
    _scores(env, [(user_id, 60 + index, 1_800_000_000 + index) for index in range(30)])
    answer = entries(board(env, "sunset"))
    assert [(entry["rank"], entry["userId"], entry["score"]) for entry in answer] == [(1, user_id, 89)]


def test_the_board_takes_the_hundred_best_and_stops_there(env):
    players = _players(env, 120)
    _scores(env, [(user_id, index % 101, 1_800_000_000 + index) for index, user_id in enumerate(players)])
    answer = entries(board(env, "sunset"))
    assert len(answer) == 100 and [entry["rank"] for entry in answer] == list(range(1, 101))
    assert [entry["score"] for entry in answer] == sorted((entry["score"] for entry in answer), reverse=True)
    assert answer[0]["score"] == 100 and len({entry["userId"] for entry in answer}) == 100


# ---- circles ----------------------------------------------------------------------------------------------------

def create(env, headers, name="家里"):
    return env.client.post("/api/circles", headers=headers, json={"name": name})


def test_a_circle_can_be_created_and_shows_its_invite_code(env):
    headers = env.login(ALICE)
    response = create(env, headers)
    assert response.status_code == 200, response.text
    circle = response.json()["circle"]
    assert list(circle) == ["id", "name", "ownerId", "inviteCode", "memberCount", "createdAt", "visibility", "memberCap"]
    assert circle["name"] == "家里" and circle["ownerId"] == env.user_id(headers) and circle["memberCount"] == 1
    assert circle["visibility"] == "private" and circle["memberCap"] == 0   # invite code only, no limit
    assert len(circle["inviteCode"]) == 12 and validation.invite_code(circle["inviteCode"]) == circle["inviteCode"]
    assert [item["id"] for item in env.client.get("/api/circles", headers=headers).json()["circles"]] == [circle["id"]]


@pytest.mark.parametrize("name", ["", " ", "x" * 31, "a\u0000b", "a‮b", "bell\u0007"])
def test_bad_circle_names_are_rejected(env, name):
    response = create(env, env.login(ALICE), name)
    assert response.status_code == 400 and error(response) == "invalid_circle_name"


def test_a_circle_name_is_cleaned_up_like_a_nickname(env):
    circle = create(env, env.login(ALICE), "  三年级\n二班  ").json()["circle"]
    assert circle["name"] == "三年级 二班"


def test_anyone_can_make_many_circles_and_each_has_its_own_code(env):
    headers = env.login(ALICE)
    codes = {create(env, headers, f"圈子{index}").json()["circle"]["inviteCode"] for index in range(5)}
    assert len(codes) == 5 and len(env.client.get("/api/circles", headers=headers).json()["circles"]) == 5


def test_a_circle_is_joined_with_its_invite_code(env):
    owner, friend = env.login(ALICE), env.login(BOB)
    circle = create(env, owner).json()["circle"]
    response = env.client.post("/api/circles/join", headers=friend, json={"inviteCode": circle["inviteCode"]})
    assert response.status_code == 200 and response.json()["circle"]["memberCount"] == 2
    assert env.client.post("/api/circles/join", headers=friend, json={"inviteCode": circle["inviteCode"]}).status_code == 200
    assert [item["id"] for item in env.client.get("/api/circles", headers=friend).json()["circles"]] == [circle["id"]]
    details = env.client.get(f"/api/circles/{circle['id']}", headers=friend).json()
    assert details["circle"]["memberCount"] == 2
    assert [member["userId"] for member in details["members"]] == [env.user_id(owner), env.user_id(friend)]
    assert list(details["members"][0]) == ["userId", "nickname", "joinedAt"]


def test_a_wrong_invite_code_finds_nothing(env):
    response = env.client.post("/api/circles/join", headers=env.login(ALICE), json={"inviteCode": "A1b2C3d4E5f6"})
    assert response.status_code == 404 and error(response) == "circle_not_found"
    assert env.client.post("/api/circles/join", headers=env.login(ALICE), json={"inviteCode": "short"}).status_code == 400


def test_only_members_see_a_circle(env):
    owner, stranger = env.login(ALICE), env.login(BOB)
    circle = create(env, owner).json()["circle"]
    response = env.client.get(f"/api/circles/{circle['id']}", headers=stranger)
    assert response.status_code == 403 and error(response) == "not_member"
    assert env.client.get(f"/api/circles/{circle['id']}").status_code == 401
    assert env.client.get("/api/circles/999", headers=owner).status_code == 404


def test_the_owner_disbands_and_the_others_leave(env):
    owner, friend, stranger = env.login(ALICE), env.login(BOB), env.login("13833330003")
    circle = create(env, owner).json()["circle"]
    env.client.post("/api/circles/join", headers=friend, json={"inviteCode": circle["inviteCode"]})
    assert env.client.delete(f"/api/circles/{circle['id']}", headers=friend).status_code == 403  # the owner only
    assert env.client.delete(f"/api/circles/{circle['id']}/leave", headers=owner).status_code == 400  # the owner disbands
    assert env.client.delete(f"/api/circles/{circle['id']}/leave", headers=stranger).status_code == 403
    assert env.client.delete(f"/api/circles/{circle['id']}/leave", headers=friend).status_code == 200
    assert env.client.get("/api/circles", headers=friend).json()["circles"] == []
    assert env.client.delete(f"/api/circles/{circle['id']}", headers=owner).status_code == 200
    assert env.client.get(f"/api/circles/{circle['id']}", headers=owner).status_code == 404
    conn = sqlite3.connect(env.settings.db_path)
    try:
        assert conn.execute("SELECT COUNT(*) FROM circle_members").fetchone()[0] == 0  # the members went with it
    finally:
        conn.close()


def test_a_member_can_be_kicked_by_the_owner_only(env):
    owner, friend, other = env.login(ALICE), env.login(BOB), env.login("13833330003")
    circle = create(env, owner).json()["circle"]
    env.client.post("/api/circles/join", headers=friend, json={"inviteCode": circle["inviteCode"]})
    env.client.post("/api/circles/join", headers=other, json={"inviteCode": circle["inviteCode"]})
    friend_id = env.user_id(friend)
    assert env.client.delete(f"/api/circles/{circle['id']}/members/{friend_id}", headers=friend).status_code == 403
    assert env.client.delete(f"/api/circles/{circle['id']}/members/{env.user_id(owner)}", headers=owner).status_code == 400
    assert env.client.delete(f"/api/circles/{circle['id']}/members/{friend_id}", headers=owner).status_code == 200
    assert env.client.get("/api/circles", headers=friend).json()["circles"] == []
    assert env.client.delete(f"/api/circles/{circle['id']}/members/9999", headers=owner).status_code == 404


def test_a_circle_board_shows_its_members_even_when_they_opted_out(env):
    owner, friend, outsider = env.login(ALICE), env.login(BOB), env.login("13833330003")
    circle = create(env, owner).json()["circle"]
    env.client.post("/api/circles/join", headers=friend, json={"inviteCode": circle["inviteCode"]})
    for headers in (owner, friend, outsider):
        assert submit(env, headers, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    env.client.patch("/api/account/board", headers=friend, json={"onBoard": False})
    answer = env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset", headers=owner, params=EASY).json()
    assert answer["itemId"] == "sunset" and answer["period"] == "all"
    assert answer["difficulty"] == "easy" and answer["speed"] == 1.0
    assert [entry["userId"] for entry in answer["entries"]] == [env.user_id(owner), env.user_id(friend)]
    assert len(entries(board(env, "sunset"))) == 2  # the public board still leaves the friend out
    assert env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset", headers=outsider).status_code == 403
    assert env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset").status_code == 401


def test_a_circle_board_follows_the_same_weekly_period(env):
    owner = env.login(ALICE)
    circle = create(env, owner).json()["circle"]
    assert submit(env, owner, submission("sunset", "easy", 1.0, SUNSET)).status_code == 200
    env.clock.now = NEXT_MONDAY
    week = env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset", headers=owner, params={"period": "week", **EASY}).json()
    assert week["entries"] == [] and week["period"] == "week"
    everything = env.client.get(f"/api/circles/{circle['id']}/leaderboard/sunset", headers=owner, params=EASY).json()
    assert len(everything["entries"]) == 1


# ---- multi-device merge -----------------------------------------------------------------------------------------

def entry(moment, entry_id="abc123"):
    return {"id": entry_id, "itemId": "sunset", "title": "日落慢拍", "cover": "sunset", "lesson": None, "bpm": 90,
            "difficulty": "easy", "speed": 1, "score": 90, "duration": 21.3, "date": moment}


def put(env, headers, body):
    return env.client.put("/api/account/data", headers=headers, json=body)


def stored(env, headers):
    return env.client.get("/api/account/data", headers=headers).json()


def test_favorites_are_merged_by_their_operations(env):
    here, elsewhere = env.login(ALICE), env.login(ALICE)
    assert put(env, here, {"favorites": ["a", "b"]}).status_code == 200
    assert put(env, elsewhere, {"favorites": ["c"], "favOps": [
        {"id": "a", "op": "remove", "at": "2026-11-30T08:00:00.000Z"},
        {"id": "c", "op": "add", "at": "2026-11-30T08:00:01.000Z"},
        {"id": "d", "op": "add", "at": "2026-11-30T08:00:02.000Z"},
        {"id": "d", "op": "add", "at": "2026-11-30T08:00:03.000Z"}]}).status_code == 200
    assert stored(env, here)["favorites"] == ["b", "c", "d"]


def test_a_favorite_has_one_state_whatever_order_the_operations_arrive_in(env):
    headers = env.login(ALICE)
    put(env, headers, {"favorites": ["keep"]})
    put(env, headers, {"favOps": [{"id": "keep", "op": "remove", "at": "2026-11-30T08:00:00Z"},
                                  {"id": "keep", "op": "add", "at": "2026-11-30T08:00:01Z"}]})
    assert stored(env, headers)["favorites"] == ["keep"]
    put(env, headers, {"favOps": [{"id": "keep", "op": "add", "at": "2026-11-30T08:00:02Z"},
                                  {"id": "keep", "op": "remove", "at": "2026-11-30T08:00:03Z"}]})
    assert stored(env, headers)["favorites"] == []


def test_favorites_stay_inside_their_limit(env):
    headers = env.login(ALICE)
    put(env, headers, {"favorites": [f"item-{index}" for index in range(300)]})
    ops = [{"id": f"more-{index}", "op": "add", "at": "2026-11-30T08:00:00Z"} for index in range(300)]
    assert put(env, headers, {"favOps": ops}).status_code == 200
    assert len(stored(env, headers)["favorites"]) == 500


def test_an_older_change_does_not_undo_a_newer_one_from_another_device(env):
    phone, tablet = env.login(ALICE), env.login(ALICE)
    put(env, phone, {"favOps": [{"id": "song", "op": "add", "at": "2026-11-30T10:00:00Z"}]})
    # The tablet was offline: its removal happened earlier and arrives later. The newer add stands.
    put(env, tablet, {"favOps": [{"id": "song", "op": "remove", "at": "2026-11-30T09:00:00Z"}]})
    assert stored(env, phone)["favorites"] == ["song"]
    put(env, tablet, {"favOps": [{"id": "song", "op": "remove", "at": "2026-11-30T11:00:00Z"}]})
    assert stored(env, phone)["favorites"] == []


def now_stamp(env):
    """The test clock as the page would write it."""
    return datetime.fromtimestamp(env.clock.now, timezone.utc).isoformat().replace("+00:00", "Z")


def test_a_device_clock_that_runs_ahead_cannot_beat_later_changes(env):
    headers = env.login(ALICE)
    # This device believes it is 2030. Its change is taken as made now, so a change one second later still wins.
    put(env, headers, {"favOps": [{"id": "song", "op": "add", "at": "2030-01-01T00:00:00Z"}]})
    assert stored(env, headers)["favorites"] == ["song"]
    env.clock.advance(1)
    put(env, headers, {"favOps": [{"id": "song", "op": "remove", "at": now_stamp(env)}]})
    assert stored(env, headers)["favorites"] == []
    # A clear in the future cannot wipe plays that have not happened yet, and the next real play survives it.
    env.clock.advance(1)
    put(env, headers, {"clearBefore": "2030-01-01T00:00:00Z", "history": [entry("2026-11-30T08:00:00.000Z")]})
    assert ids(stored(env, headers)) == []
    env.clock.advance(1)
    put(env, headers, {"clearBefore": NEVER, "history": [entry(now_stamp(env), "later1")]})
    assert ids(stored(env, headers)) == ["later1"]


NEVER = "1970-01-01T00:00:00.000Z"   # what a page that never cleared its history sends as clearBefore


def hours(start, count, prefix):
    """`count` history entries an hour apart from `start` (seconds since 1970), oldest first."""
    return [entry(datetime.fromtimestamp(start + index * 3600, timezone.utc).isoformat().replace("+00:00", "Z"),
                  f"{prefix}{index:03d}") for index in range(count)]


def ids(data):
    return [item["id"] for item in data["history"]]


def test_history_is_a_union_of_both_devices_capped_at_the_newest_hundred(env):
    here, elsewhere = env.login(ALICE), env.login(ALICE)
    assert put(env, here, {"clearBefore": NEVER, "history": [entry("2026-11-29T08:00:00.000Z", "aaa111")]}).status_code == 200
    put(env, elsewhere, {"clearBefore": NEVER, "history": [entry("2026-11-30T08:00:00.000Z", "bbb222"),
                                                           entry("2026-11-29T08:00:00.000Z", "aaa111")]})
    assert ids(stored(env, here)) == ["bbb222", "aaa111"]  # each entry once, newest first
    # Ninety plays on the phone and thirty on the tablet, interleaved half an hour apart, all before the two above.
    put(env, here, {"clearBefore": NEVER, "history": hours(1_790_000_000, 90, "p")})
    put(env, elsewhere, {"clearBefore": NEVER, "history": hours(1_790_000_000 + 1800, 30, "t")})
    history = ids(stored(env, here))
    # 122 different entries; the 22 oldest (p000–p010 and t000–t010) make room for the newest hundred.
    assert len(history) == 100 and history[:3] == ["bbb222", "aaa111", "p089"]
    assert {"p010", "t010"}.isdisjoint(history) and {"p011", "t011", "t029"} <= set(history)


def test_a_clear_removes_the_older_entries_on_every_device(env):
    here, elsewhere = env.login(ALICE), env.login(ALICE)
    put(env, here, {"clearBefore": NEVER, "history": [entry("2026-11-01T08:00:00.000Z", "old111"),
                                                      entry("2026-11-20T08:00:00.000Z", "new222")]})
    put(env, elsewhere, {"clearBefore": "2026-11-10T00:00:00.000Z",
                         "history": [entry("2026-11-25T08:00:00.000Z", "new333")]})
    assert ids(stored(env, here)) == ["new333", "new222"]
    # The clear stays in force: a device that still holds the old entry cannot bring it back.
    put(env, here, {"clearBefore": NEVER, "history": [entry("2026-11-01T08:00:00.000Z", "old111")]})
    assert ids(stored(env, here)) == ["new333", "new222"]
    # A clear on its own, with no history in the same request, applies too.
    put(env, elsewhere, {"clearBefore": "2026-11-22T00:00:00.000Z"})
    assert ids(stored(env, here)) == ["new333"]


def test_the_recording_of_the_later_device_wins(env):
    here, elsewhere = env.login(ALICE), env.login(ALICE)
    old = {"notes": [{"pad": "kick", "velocity": 1, "time": 0.5}], "duration": 2.5}
    new = {"notes": [{"pad": "snare", "velocity": 0.5, "time": 1}], "duration": 3.5}
    put(env, here, {"recording": old, "recUpdatedAt": "2026-11-30T08:00:00.000Z"})
    put(env, elsewhere, {"recording": new, "recUpdatedAt": "2026-11-30T09:00:00.000Z"})
    assert stored(env, here)["recording"] == new
    put(env, here, {"recording": old, "recUpdatedAt": "2026-11-30T07:00:00.000Z"})
    assert stored(env, here)["recording"] == new


def test_a_field_sent_without_its_merge_info_still_replaces_what_was_stored(env):
    # A page from before the merge sends whole records: they replace what was there, as before.
    headers = env.login(ALICE)
    put(env, headers, {"favorites": ["a", "b"], "history": [entry("2026-11-29T08:00:00.000Z")],
                       "recording": {"notes": [], "duration": 1}, "recUpdatedAt": "2026-11-30T08:00:00Z"})
    put(env, headers, {"favorites": ["c"], "history": [], "recording": None})
    data = stored(env, headers)
    assert data["favorites"] == ["c"] and data["history"] == [] and data["recording"] is None
    # The replaced recording counts as saved now: an older one from a merging page does not come back.
    put(env, headers, {"recording": {"notes": [], "duration": 2}, "recUpdatedAt": "2026-11-30T09:00:00Z"})
    assert stored(env, headers)["recording"] is None


@pytest.mark.parametrize("body", [
    {"favOps": "a"},
    {"favOps": [{"id": "a", "op": "toggle", "at": "2026-11-30T08:00:00Z"}]},
    {"favOps": [{"id": "a", "op": "add"}]},
    {"favOps": [{"id": "a b", "op": "add", "at": "2026-11-30T08:00:00Z"}]},
    {"favOps": [{"id": f"a{index}", "op": "add", "at": "2026-11-30T08:00:00Z"} for index in range(501)]},
    {"clearBefore": "<svg onload=1>"},
    {"recUpdatedAt": "not a time"},
    {"recording": {"notes": [], "duration": 1}, "recUpdatedAt": "<b>"},
])
def test_malformed_merge_fields_are_rejected(env, body):
    response = put(env, env.login(ALICE), body)
    assert response.status_code == 400, response.text
