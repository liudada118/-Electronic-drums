"""The judge, again on the server: a submitted score counts only after its strikes are played through the rules of
engine.js createJudge, the way app.js hitPad feeds them in (update(t), then hit(pad, t)). A strike takes the nearest
pending note of its pad within the good window; failing that it marks the nearest pending note of any pad as a wrong
zone, and failing that it is an extra. Notes the clock has left behind are misses, and a miss breaks the combo."""
from __future__ import annotations

import hashlib
import json
import math
from bisect import bisect_left, bisect_right
from pathlib import Path

CHARTS = Path(__file__).parent.parent / "charts" / "all_charts.json"   # written by tools/export-charts.cjs
EPSILON = 1e-9         # engine.js
GOOD_WINDOW = 0.15     # engine.js createJudge defaults, in seconds
PERFECT_WINDOW = 0.075
FULL_PREFIX = "full-"
LESSON_PREFIX = "lesson-"
SPEED_KEYS = {0.75: "0.75", 1.0: "1.0", 1.25: "1.25"}   # the speeds the page offers, as the export spells them
ITEM_BLACKLIST = frozenset({"tianwailaiwu"})   # unlicensed: may never appear on a leaderboard


def _js_number(value: float):
    # JSON.stringify writes 15 where Python writes 15.0.
    return int(value) if float(value).is_integer() else value


def chart_hash(notes) -> str:
    """SHA-256 of the canonical chart, as the exporter and the page write it: JSON.stringify([{id, pad, t}]) with
    every time rounded to six decimals."""
    rows = [{"id": note["id"], "pad": note["pad"], "t": _js_number(round(note["time"], 6))} for note in notes]
    return hashlib.sha256(json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def _load() -> dict:
    charts = json.loads(CHARTS.read_text(encoding="utf-8"))
    for key, chart in charts.items():
        # A submission is checked against this value: it has to be the hash of the notes it is judged with.
        if chart_hash(chart["notes"]) != chart["hash"]:
            raise RuntimeError(f"谱面 {key} 的校验值与音符对不上，请重新运行 tools/export-charts.cjs")
    return charts


# Loaded once, when the service starts: a missing or broken export stops the start, not the first submission.
CHARTS_BY_KEY = _load()


def blacklisted(item_id: str) -> bool:
    # The page names a full song "full-<track>"; the list names the track.
    return item_id in ITEM_BLACKLIST or item_id.removeprefix(FULL_PREFIX) in ITEM_BLACKLIST


def get_chart(item_id: str, difficulty: str, speed: float) -> dict | None:
    """Full songs have one chart at every speed (only the music is played faster or slower); short songs are
    rebuilt at each speed's tempo, so they have one chart per speed."""
    if blacklisted(item_id):
        return None
    if item_id.startswith(FULL_PREFIX):
        return CHARTS_BY_KEY.get(f"{item_id}:{difficulty}")
    return CHARTS_BY_KEY.get(f"{item_id}:{difficulty}:{SPEED_KEYS.get(float(speed))}")


def get_lesson_chart(lesson_id: str, difficulty: str, speed: float) -> dict | None:
    # The page names a lesson by its bare id, which can be a song's id too ('pulse'); the export files lessons
    # under "lesson-<id>".
    return CHARTS_BY_KEY.get(f"{LESSON_PREFIX}{lesson_id}:{difficulty}:{SPEED_KEYS.get(float(speed))}")


def rejudge(chart: dict, events, speed: float, item_id: str) -> dict:
    """The counters engine.js would show after these strikes: {score, hits, perfect, good, miss, wrong, extra,
    maxCombo, total}. A full song keeps the page's speed-dependent windows (app.js startSongGame); a short song's
    chart was built at its tempo already, so its windows stay 75 / 150 ms of chart time."""
    factor = speed if item_id.startswith(FULL_PREFIX) else 1
    good, perfect = GOOD_WINDOW * factor, PERFECT_WINDOW * factor
    notes = sorted(chart["notes"], key=lambda note: note["time"])   # stable, as Array.prototype.sort is
    times = [note["time"] for note in notes]
    state = ["pending"] * len(notes)
    by_id = {note.get("id"): index for index, note in enumerate(notes)}
    counts = {"hits": 0, "perfect": 0, "good": 0, "miss": 0, "wrong": 0, "extra": 0, "combo": 0, "maxCombo": 0}
    passed = 0           # notes before this index have been through update(): a miss is never taken back
    clock = -math.inf    # the latest time update() has seen

    def nearest(time: float, pad: str | None):
        # Only notes near `time` can be in the window: the scan of engine.js, over a slice a little wider.
        chosen, distance = None, math.inf
        for index in range(bisect_left(times, time - good - 1e-6), bisect_right(times, time + good + 1e-6)):
            if state[index] != "pending" or (pad is not None and notes[index]["pad"] != pad):
                continue
            d = abs(time - times[index])
            if d <= good + EPSILON and d < distance - EPSILON:
                chosen, distance = index, d
        return chosen

    for event in events:
        if event["rating"] == "miss":
            # The page's clock left this note behind (slow sensor input included). The page knows when its own
            # frames ran; the service does not, so the miss is carried in the strike list and applied as given.
            index = by_id.get(event.get("noteId"))
            if index is not None and state[index] == "pending":
                state[index] = "miss"
                counts["miss"] += 1
                counts["combo"] = 0
            continue
        pad, time = event["pad"], event["t"]
        if time is None:   # engine.js: a strike without a usable time finds no note
            counts["combo"] = 0
            counts["extra"] += 1
            continue
        clock = max(clock, time)
        while passed < len(notes) and clock - times[passed] > good + EPSILON:   # update(t)
            if state[passed] == "pending":
                state[passed] = "miss"
                counts["miss"] += 1
                counts["combo"] = 0
            passed += 1
        target = nearest(time, pad)   # hit(pad, t)
        if target is not None:
            rating = "perfect" if abs(time - times[target]) <= perfect + EPSILON else "good"
            state[target] = rating
            counts["hits"] += 1
            counts[rating] += 1
            counts["combo"] += 1
            counts["maxCombo"] = max(counts["maxCombo"], counts["combo"])
            continue
        counts["combo"] = 0
        wrong = nearest(time, None)
        if wrong is not None:
            state[wrong] = "wrong"
            counts["wrong"] += 1
        else:
            counts["extra"] += 1

    # The run ends with update(duration + 0.4): whatever is still pending was missed.
    counts["miss"] += state.count("pending")
    total = len(notes)
    # Math.round: halves go up, where Python's round() would go to the even neighbour.
    score = math.floor(100 * counts["hits"] / (total + counts["extra"]) + 0.5) if total else 0
    return {"score": score, "hits": counts["hits"], "perfect": counts["perfect"], "good": counts["good"],
            "miss": counts["miss"], "wrong": counts["wrong"], "extra": counts["extra"],
            "maxCombo": counts["maxCombo"], "total": total}
