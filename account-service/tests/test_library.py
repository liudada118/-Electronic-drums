"""Song library, licenses and chart versions: the rules that keep unlicensed music off the shelf."""
from datetime import datetime, timezone

from account_service import security
from account_service.validation import when

from conftest import Env

USER = "operator"
PASSWORD = "sample-pass-1"


def login(env):
    response = env.client.post("/api/admin/login", json={"username": USER, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["token"]}


def fixed_admin(tmp_path):
    env = Env(tmp_path, environ={"ACCOUNT_ADMIN_PHONES": ""}, admin_user=USER,
              admin_password_hash=security.hash_password(PASSWORD))
    return env, login(env)


def later(env, days):
    """Moves the clock on; the admin session (twelve hours) is over by then, so sign in again."""
    env.clock.advance(days * 86400)
    return login(env)


def day(env, offset_days):
    return datetime.fromtimestamp(env.clock.now + offset_days * 86400, timezone.utc).date().isoformat()


def create_song(env, headers, **body):
    payload = {"title": "示例歌曲", "artist": "示例乐队", "bpm": 90}
    payload.update(body)
    response = env.client.post("/api/admin/songs", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["song"]


def add_license(env, headers, song_id, **body):
    payload = {"provider": "示例版权方", "licenseType": "录音授权", "expiresAt": day(env, 365)}
    payload.update(body)
    return env.client.post(f"/api/admin/songs/{song_id}/licenses", json=payload, headers=headers)


def publish(env, headers, song_id):
    return env.client.patch(f"/api/admin/songs/{song_id}", json={"status": "published"}, headers=headers)


def test_a_song_is_a_draft_until_it_has_a_license(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    assert song["status"] == "draft" and song["licenseState"] == "none" and song["live"] is False

    blocked = publish(env, headers, song["id"])
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "license_required"

    license_response = add_license(env, headers, song["id"])
    assert license_response.status_code == 200, license_response.text
    assert license_response.json()["license"]["state"] == "active"

    published = publish(env, headers, song["id"])
    assert published.status_code == 200, published.text
    assert published.json()["song"]["status"] == "published"
    assert published.json()["song"]["live"] is True and published.json()["song"]["publishedAt"] is not None


def test_a_license_that_starts_later_does_not_count_yet(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"], startsAt=day(env, 5))
    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    assert detail["licenseState"] == "pending"
    assert publish(env, headers, song["id"]).status_code == 409

    headers = later(env, 6)
    assert publish(env, headers, song["id"]).status_code == 200


def test_an_expired_license_leaves_the_song_published_but_not_live(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"], expiresAt=day(env, 10))
    assert publish(env, headers, song["id"]).status_code == 200
    headers = later(env, 11)

    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    assert detail["status"] == "published" and detail["licenseState"] == "expired" and detail["live"] is False
    overview = env.client.get("/api/admin/overview", headers=headers).json()
    assert overview["songs"]["live"] == 0
    assert overview["uncovered"] == [{"songId": song["id"], "title": song["title"]}]
    assert overview["licenses"]["inEffect"] == 0 and overview["licenses"]["expired"] == 1

    # Renewing brings it back without touching the shelf state.
    add_license(env, headers, song["id"], expiresAt=day(env, 365))
    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    assert detail["live"] is True and detail["licenseState"] == "active"


def test_the_last_effective_license_cannot_be_removed_while_published(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    license_id = add_license(env, headers, song["id"]).json()["license"]["id"]
    assert publish(env, headers, song["id"]).status_code == 200

    assert env.client.patch(f"/api/admin/licenses/{license_id}", json={"status": "revoked"},
                            headers=headers).status_code == 409
    assert env.client.delete(f"/api/admin/licenses/{license_id}", headers=headers).status_code == 409
    assert env.client.patch(f"/api/admin/licenses/{license_id}", json={"expiresAt": day(env, -1)},
                            headers=headers).status_code == 409

    assert env.client.patch(f"/api/admin/songs/{song['id']}", json={"status": "draft"},
                            headers=headers).status_code == 200
    assert env.client.delete(f"/api/admin/licenses/{license_id}", headers=headers).status_code == 200


def test_another_license_allows_revoking_the_first(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    first = add_license(env, headers, song["id"]).json()["license"]["id"]
    add_license(env, headers, song["id"], provider="另一家版权方")
    assert publish(env, headers, song["id"]).status_code == 200
    assert env.client.patch(f"/api/admin/licenses/{first}", json={"status": "revoked"},
                            headers=headers).status_code == 200


def test_a_published_song_cannot_be_deleted(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"])
    publish(env, headers, song["id"])
    assert env.client.delete(f"/api/admin/songs/{song['id']}", headers=headers).status_code == 409
    env.client.patch(f"/api/admin/songs/{song['id']}", json={"status": "draft"}, headers=headers)
    assert env.client.delete(f"/api/admin/songs/{song['id']}", headers=headers).status_code == 200


def test_chart_versions_one_per_difficulty_and_older_ones_are_retired(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    first = env.client.post(f"/api/admin/songs/{song['id']}/charts",
                            json={"difficulty": "normal", "noteCount": 812, "durationMs": 213000}, headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["chart"]["version"] == 1 and first.json()["chart"]["status"] == "draft"
    first_id = first.json()["chart"]["id"]
    assert add_license(env, headers, song["id"]).status_code == 200
    assert publish(env, headers, song["id"]).status_code == 200

    assert env.client.patch(f"/api/admin/charts/{first_id}", json={"status": "published"},
                            headers=headers).status_code == 200
    second = env.client.post(f"/api/admin/songs/{song['id']}/charts",
                             json={"difficulty": "normal", "noteCount": 900}, headers=headers).json()["chart"]
    assert second["version"] == 2
    assert env.client.patch(f"/api/admin/charts/{second['id']}", json={"status": "published"},
                            headers=headers).status_code == 200

    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    states = {chart["version"]: chart["status"] for chart in detail["chartList"]}
    assert states == {2: "published", 1: "archived"}
    assert detail["publishedCharts"] == 1
    # A published version cannot be deleted; publishing an older one again is the rollback.
    assert env.client.delete(f"/api/admin/charts/{second['id']}", headers=headers).status_code == 409
    assert env.client.patch(f"/api/admin/charts/{first_id}", json={"status": "published"},
                            headers=headers).status_code == 200
    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    assert {chart["version"]: chart["status"] for chart in detail["chartList"]} == {2: "archived", 1: "published"}


def test_chart_data_is_kept_and_counted(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    data = {"notes": [{"pad": "KICK", "time": 0.5}, {"pad": "SNARE", "time": 0.75}], "bpm": 90}
    created = env.client.post(f"/api/admin/songs/{song['id']}/charts", json={"data": data}, headers=headers)
    assert created.status_code == 200, created.text
    chart = created.json()["chart"]
    assert chart["hasData"] is True and chart["noteCount"] == 2
    fetched = env.client.get(f"/api/admin/charts/{chart['id']}", headers=headers)
    assert fetched.json()["chart"]["data"] == data


def test_a_chart_can_be_made_current_before_the_song_goes_on_the_shelf(tmp_path):
    # Otherwise a song would have to go live with no chart to play.
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    chart = env.client.post(f"/api/admin/songs/{song['id']}/charts", json={"difficulty": "easy"},
                            headers=headers).json()["chart"]
    current = env.client.patch(f"/api/admin/charts/{chart['id']}", json={"status": "published"}, headers=headers)
    assert current.status_code == 200 and current.json()["chart"]["status"] == "published"
    detail = env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).json()["song"]
    assert detail["status"] == "draft" and detail["live"] is False and detail["publishedCharts"] == 1


def test_overview_counts_the_library_and_warns_about_expiring_licenses(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"], expiresAt=day(env, 12))
    assert publish(env, headers, song["id"]).status_code == 200

    data = env.client.get("/api/admin/overview", headers=headers).json()
    assert data["songs"]["total"] == 1 and data["songs"]["published"] == 1 and data["songs"]["live"] == 1
    assert data["licenses"]["inEffect"] == 1 and data["licenses"]["expiring"] == 1
    assert data["licenses"]["warningDays"] == 30
    assert data["expiring"][0]["songId"] == song["id"] and data["expiring"][0]["provider"] == "示例版权方"
    assert data["uncovered"] == []
    assert data["users"]["total"] >= 0


def test_library_changes_are_audited_with_a_short_detail(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"])
    publish(env, headers, song["id"])
    audit = env.client.get("/api/admin/audit?pageSize=20", headers=headers).json()
    by_action = {item["action"]: item for item in audit["items"]}
    assert by_action["song.create"]["detail"] == "示例歌曲"
    assert by_action["license.create"]["detail"] == "示例版权方"
    assert by_action["song.publish"]["actorId"] == 0
    assert all("138" not in str(item) for item in audit["items"])


def test_invalid_fields_are_refused(tmp_path):
    env, headers = fixed_admin(tmp_path)
    for body in ({"title": ""}, {"title": "x", "bpm": 1000}, {"title": "x", "difficulty": "nightmare"},
                 {"title": "x", "audioUrl": "javascript:alert(1)"}, {"title": "x" * 121}):
        response = env.client.post("/api/admin/songs", json=body, headers=headers)
        assert response.status_code == 400, (body, response.text)


def test_license_period_must_run_forwards(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    response = add_license(env, headers, song["id"], startsAt=day(env, 10), expiresAt=day(env, 5))
    assert response.status_code == 400
    assert "到期" in response.json()["error"]["message"]


def test_a_date_without_a_time_is_a_china_day():
    start = when("2026-12-31", "开始")
    end = when("2026-12-31", "到期", end_of_day=True)
    assert datetime.fromtimestamp(start, timezone.utc).isoformat() == "2026-12-30T16:00:00+00:00"
    assert end - start == 86399
    assert when("", "开始") is None and when(None, "到期") is None


def test_oversized_chart_data_is_refused(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    response = env.client.post(f"/api/admin/songs/{song['id']}/charts",
                              json={"data": {"notes": ["x" * 300000]}}, headers=headers)
    assert response.status_code == 413


def test_only_admins_can_use_the_library(tmp_path):
    env, headers = fixed_admin(tmp_path)
    user_headers = env.login("13811110001")
    assert env.client.get("/api/admin/songs", headers=user_headers).status_code == 403
    assert env.client.post("/api/admin/songs", json={"title": "x"}, headers=user_headers).status_code == 403
    assert env.client.get("/api/admin/overview", headers=user_headers).status_code == 403


def test_deleting_a_draft_song_removes_its_charts_and_licenses(tmp_path):
    env, headers = fixed_admin(tmp_path)
    song = create_song(env, headers)
    add_license(env, headers, song["id"])
    env.client.post(f"/api/admin/songs/{song['id']}/charts", json={"difficulty": "easy"}, headers=headers)
    assert env.client.delete(f"/api/admin/songs/{song['id']}", headers=headers).status_code == 200
    assert env.client.get(f"/api/admin/songs/{song['id']}", headers=headers).status_code == 404
