from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from sqlalchemy import delete, event
from test_api import DRAFT, PASSWORD, login

from patterna.auth import database
from patterna.body_limit import BodyLimitMiddleware
from patterna.main import app
from patterna.models import Practice, Problem, Progress, Solution, StatusChange


@contextmanager
def owner_database():
    iterator = app.dependency_overrides[database]()
    try:
        yield next(iterator)
    finally:
        iterator.close()


def saved_work(browser):
    login(browser)
    assert (
        browser.patch(
            "/api/problems/1/progress", json={"status": "Solved", "needsReview": True}
        ).status_code
        == 200
    )
    assert (
        browser.put(
            f"/api/problems/1/practices/{(practice_id := uuid4())}",
            json={"id": str(practice_id), "date": "2026-11-01"},
        ).status_code
        == 200
    )
    assert (
        browser.put(
            f"/api/problems/1/solutions/{uuid4()}", json={**DRAFT, "version": 0}
        ).status_code
        == 200
    )
    return browser.get("/api/data/export").json()


def test_default_session_is_30_days_and_logout_revokes_it(client):
    response = client.post("/api/session", json={"password": PASSWORD})
    assert "Max-Age=2592000" in response.headers["set-cookie"]
    cookie = client.cookies.get("patterna_session")
    assert client.delete("/api/session").status_code == 204
    assert (
        client.get(
            "/api/workspace", headers={"Cookie": f"patterna_session={cookie}"}
        ).status_code
        == 401
    )


@pytest.mark.parametrize("value", ["bad", "0", "91"])
def test_invalid_session_duration_fails_cleanly(client, monkeypatch, value):
    monkeypatch.setenv("PATTERNA_SESSION_DAYS", value)
    assert client.post("/api/session", json={"password": PASSWORD}).status_code == 503


def test_session_duration_is_configurable(client, monkeypatch):
    monkeypatch.setenv("PATTERNA_SESSION_DAYS", "14")
    response = client.post("/api/session", json={"password": PASSWORD})
    assert "Max-Age=1209600" in response.headers["set-cookie"]


def test_manual_status_dates_preserve_unknown_history_and_noop_retries(client):
    login(client)
    with owner_database() as db:
        db.add(Progress(problem_id=1, status="Solved"))
        db.commit()
    original = client.patch(
        "/api/problems/1/progress", json={"needsReview": True}
    ).json()
    assert original["firstSolvedAt"] is None and original["statusChangedAt"] is None
    assert client.get("/api/problems/1/status-history").json() == []
    client.patch("/api/problems/1/progress", json={"status": "Unsolved"})
    solved = client.patch("/api/problems/1/progress", json={"status": "Solved"}).json()
    assert solved["firstSolvedAt"] == solved["statusChangedAt"]
    assert (
        client.patch("/api/problems/1/progress", json={"status": "Solved"}).json()
        == solved
    )
    history = client.get("/api/problems/1/status-history").json()
    assert [(entry["fromStatus"], entry["toStatus"]) for entry in history] == [
        ("Solved", "Unsolved"),
        ("Unsolved", "Solved"),
    ]
    changed = client.patch(
        "/api/problems/1/progress", json={"status": "In progress"}
    ).json()
    assert changed["firstSolvedAt"] == solved["firstSolvedAt"]
    assert client.get("/api/workspace").json()["problems"][0]["history"] == []


def second_problem():
    return Problem(
        id=3,
        title="Égalité",
        difficulty="Hard",
        category="Arrays",
        lc_slug="another",
        nc_slug="another",
        lists=["nc250"],
        list_categories={"nc250": "Arrays"},
        tags=["a", "b"],
    )


def test_workspace_groups_history_in_order_and_keeps_unpractised_problems(client):
    login(client)
    with owner_database() as db:
        db.add(second_problem())
        db.add_all(
            Practice(id=UUID(int=n), problem_id=1, date=date(2024, 1, day))
            for n, day in [(3, 1), (1, 2), (2, 1)]
        )
        db.commit()

    with recorded_statements() as statements:
        payload = client.get("/api/workspace?include_solutions=false").json()
    # One session check and one catalogue query, independent of practice count.
    assert statements == ["SELECT", "SELECT"]
    first, last = payload["problems"]
    assert [first["id"], last["id"]] == [1, 3]
    assert first["history"] == [
        {"id": str(UUID(int=n)), "date": f"2024-01-0{day}"}
        for n, day in [(2, 1), (3, 1), (1, 2)]
    ]
    assert last["title"] == "Égalité"
    assert last["difficulty"] == "Hard" and last["category"] == "Arrays"
    assert last["lists"] == ["nc250"] and last["tags"] == ["a", "b"]
    assert last["lcSlug"] == "another" and last["ncSlug"] == "another"
    assert last["listCategories"] == {"nc250": "Arrays"}
    assert last["status"] == "Not started"
    assert last["needsReview"] is False
    assert last["history"] == []
    assert last["firstSolvedAt"] is None and last["statusChangedAt"] is None

    progress = client.patch(
        "/api/problems/3/progress", json={"status": "Solved"}
    ).json()
    updated = client.get("/api/workspace").json()["problems"][1]
    assert updated["status"] == "Solved"
    assert updated["firstSolvedAt"] == progress["firstSolvedAt"]
    assert updated["statusChangedAt"] == progress["statusChangedAt"]


def test_empty_catalogue_is_an_empty_workspace(client):
    login(client)
    with owner_database() as db:
        db.execute(delete(Problem))
        db.commit()
    assert client.get("/api/workspace").json() == {"problems": [], "solutions": []}


def test_light_workspace_excludes_solution_contents_and_lazy_route_is_private(client):
    assert client.get("/api/problems/1/solutions").status_code == 401
    saved_work(client)
    assert (
        client.get("/api/workspace?include_solutions=false").json()["solutions"] == []
    )
    # Old frontend clients remain compatible during deployment.
    assert len(client.get("/api/workspace").json()["solutions"]) == 1
    assert (
        client.get("/api/problems/1/solutions").json()[0]["thoughts"]
        == DRAFT["thoughts"]
    )
    assert client.get("/api/problems/999/solutions").status_code == 404


def test_export_restore_round_trip_remaps_problem_ids_and_preserves_timestamps(client):
    backup = saved_work(client)
    assert set(backup) == {
        "format",
        "version",
        "exportedAt",
        "problems",
        "progress",
        "practices",
        "solutions",
        "statusChanges",
    }
    with owner_database() as db:
        for model in [StatusChange, Solution, Practice, Progress, Problem]:
            db.execute(delete(model))
        db.add(
            Problem(
                id=77,
                title="Renamed catalogue title",
                difficulty="Easy",
                category="Arrays & Hashing",
                lc_slug=backup["problems"][0]["lcSlug"],
                nc_slug="",
                lists=["nc250"],
                tags=[],
            )
        )
        db.commit()
    preview = client.post("/api/data/restore/preview", json=backup)
    assert preview.status_code == 200, preview.text
    assert all(
        preview.json()[kind]["added"] == 1
        for kind in ["progress", "practices", "solutions", "statusChanges"]
    )
    assert client.get("/api/problems/77/solutions").json() == []
    restored = client.post("/api/data/restore", json=backup)
    assert restored.status_code == 200 and restored.json()["applied"] is True
    exported = client.get("/api/data/export").json()
    for kind in ["progress", "practices", "solutions", "statusChanges"]:
        assert exported[kind] == [{**entry, "problemId": 77} for entry in backup[kind]]
    repeated = client.post("/api/data/restore", json=backup).json()
    assert all(
        repeated[kind]["added"] == 0 and repeated[kind]["unchanged"] == 1
        for kind in ["progress", "practices", "solutions", "statusChanges"]
    )


@contextmanager
def recorded_statements():
    with owner_database() as db:
        engine = db.get_bind()
    statements = []

    def count_queries(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement.split()[0])

    event.listen(engine, "before_cursor_execute", count_queries)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", count_queries)


def test_restore_batches_practice_history_without_overwriting_conflicts(client):
    login(client)
    backup = client.get("/api/data/export").json()
    backup["practices"] = [
        {"id": str(UUID(int=n)), "problemId": 1, "date": "2025-01-01"}
        for n in range(1, 502)
    ]
    with owner_database() as db:
        db.add(Practice(id=UUID(int=501), problem_id=1, date=date(2025, 2, 1)))
        db.commit()

    with recorded_statements() as statements:
        for path, added in (("restore/preview", 500), ("restore", 500), ("restore", 0)):
            statements.clear()
            result = client.post(f"/api/data/{path}", json=backup)
            assert result.status_code == 200
            counts = result.json()["practices"]
            assert counts["conflicts"] == 1
            assert result.json()["issues"][0]["kind"] == "practices"
            assert len(statements) < 20, len(statements)
            assert counts["added"] == added
            assert counts["unchanged"] == 500 - added
            if path.endswith("preview"):
                assert "INSERT" not in statements
    stored = client.get("/api/data/export").json()["practices"]
    assert len(stored) == 501
    assert stored[-1]["date"] == "2025-02-01"


def test_restore_rolls_back_if_a_skipped_record_disappears(client):
    backup = saved_work(client)
    original = backup["practices"][0]
    backup["practices"].append({**original, "id": str(uuid4())})
    with owner_database() as db:
        engine = db.get_bind()

    def remove_conflict(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith("INSERT INTO practices"):
            conn.execute(delete(Practice).where(Practice.id == UUID(original["id"])))

    event.listen(engine, "after_cursor_execute", remove_conflict)
    try:
        response = client.post("/api/data/restore", json=backup)
        assert response.status_code == 409
    finally:
        event.remove(engine, "after_cursor_execute", remove_conflict)
    assert client.get("/api/data/export").json()["practices"] == [original]


def test_restore_keeps_conflicting_solutions_and_progress(client):
    backup = saved_work(client)
    solution = backup["solutions"][0]
    path = f"/api/problems/1/solutions/{solution['id']}"
    client.put(
        path,
        json={
            **DRAFT,
            "thoughts": "Newer personal work",
            "version": solution["version"],
        },
    )
    client.patch("/api/problems/1/progress", json={"status": "Unsolved"})
    for endpoint in ["/api/data/restore/preview", "/api/data/restore"]:
        result = client.post(endpoint, json=backup)
        assert result.status_code == 200
        assert result.json()["solutions"]["conflicts"] == 1
        assert result.json()["progress"]["conflicts"] == 1
    assert (
        client.get("/api/problems/1/solutions").json()[0]["thoughts"]
        == "Newer personal work"
    )
    assert client.get("/api/workspace").json()["problems"][0]["status"] == "Unsolved"


def test_invalid_restore_is_atomic_and_missing_catalogue_is_reported(client):
    backup = saved_work(client)
    before = client.get("/api/workspace").json()
    backup["practices"][0]["problemId"] = 999
    assert client.post("/api/data/restore", json=backup).status_code == 422
    assert client.get("/api/workspace").json() == before
    backup["practices"][0]["problemId"] = 1
    backup["problems"][0]["lcSlug"] = "unavailable-catalogue-problem"
    result = client.post("/api/data/restore", json=backup).json()
    assert result["solutions"]["unavailable"] == 1 and result["solutions"]["added"] == 0
    assert client.get("/api/workspace").json() == before


def test_backup_requires_its_version_and_unique_identities(client):
    backup = saved_work(client)
    backup["solutions"].append(backup["solutions"][0])
    assert client.post("/api/data/restore", json=backup).status_code == 422
    backup["solutions"].pop()
    del backup["format"]
    assert client.post("/api/data/restore/preview", json=backup).status_code == 422


def test_export_preserves_saved_dates_after_a_clock_correction(client):
    login(client)
    with owner_database() as db:
        db.add(
            Practice(
                id=uuid4(),
                problem_id=1,
                date=(datetime.now(UTC) + timedelta(days=1)).date(),
            )
        )
        db.commit()
    response = client.get("/api/data/export")
    assert response.status_code == 200
    assert client.post("/api/data/restore", json=response.json()).status_code == 200


def test_backup_endpoints_require_owner_and_application_header(client):
    assert client.get("/api/data/export").status_code == 401
    assert client.get("/api/problems/1/status-history").status_code == 401
    backup = saved_work(client)
    assert (
        client.post(
            "/api/data/restore", headers={"X-Patterna-Request": ""}, json=backup
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/data/restore",
            headers={"Content-Length": str(33 * 1024 * 1024)},
            content="{}",
        ).status_code
        == 413
    )


def test_streamed_body_is_bounded_without_a_content_length():
    limited = FastAPI()
    limited.add_middleware(BodyLimitMiddleware, maximum=100)

    @limited.post("/")
    async def consume(request: Request):
        return {"size": len(await request.body())}

    with TestClient(limited) as browser:
        assert (
            browser.post("/", content=iter([b"x" * 60, b"y" * 60])).status_code == 413
        )


def test_browser_import_batches_large_practice_history_and_preserves_defaults(client):
    login(client)
    with owner_database() as db:
        db.add(second_problem())
        db.commit()
    prior = {"id": str(uuid4()), "date": "2025-01-02"}
    assert client.put(f"/api/problems/1/practices/{prior['id']}", json=prior).is_success
    practices = [
        {"id": str(uuid4()), "problemId": 1, "date": "2025-01-01"} for _ in range(500)
    ]
    payload = {
        "id": str(uuid4()),
        "progress": [
            {"problemId": 1, "needsReview": True},
            {"problemId": 3, "status": "Unsolved"},
        ],
        "practices": [
            *practices,
            practices[0],
            {**prior, "problemId": 1, "date": "2025-02-01"},
        ],
        "solutions": [],
    }
    with recorded_statements() as queries:
        response = client.post(
            "/api/browser-import?include_solutions=false", json=payload
        )
    assert response.status_code == 200
    problem, other = response.json()["problems"]
    assert other["status"] == "Unsolved" and not other["needsReview"]
    assert problem["needsReview"] and problem["status"] == "Not started"
    assert len(problem["history"]) == 501 and problem["history"][-1] == prior
    assert len(queries) < 20, len(queries)


def test_boolean_version_cannot_authorize_a_solution_update(client):
    backup = saved_work(client)
    row = backup["solutions"][0]
    response = client.put(
        f"/api/problems/1/solutions/{row['id']}",
        json={**DRAFT, "code": "changed", "version": True},
    )
    assert response.status_code == 422
    assert client.get("/api/problems/1/solutions").json() == [row]


@pytest.mark.parametrize(
    "kind,field,value",
    [
        ("practices", "date", 0),
        ("practices", "date", "2026-01-01T00:00:00Z"),
        ("solutions", "version", True),
        ("progress", "problemId", True),
        (None, "version", True),
    ],
)
def test_backup_rejects_coerced_dates_and_identities(client, kind, field, value):
    backup = saved_work(client)
    row = backup[kind][0] if kind else backup
    row[field] = value
    for path in ("restore/preview", "restore"):
        assert client.post("/api/data/" + path, json=backup).status_code == 422


def test_restore_rejects_unreadable_utc_timestamps_before_inserting(client):
    backup = saved_work(client)
    row = backup["solutions"][0]
    original = row.copy()
    row["id"] = str(uuid4())
    for timestamp in ("0001-01-01T00:00:00+01:00", "9999-12-31T23:59:59-01:00"):
        row["createdAt"] = timestamp
        for path in ("restore/preview", "restore"):
            assert client.post("/api/data/" + path, json=backup).status_code == 422
    assert client.get("/api/data/export").json()["solutions"] == [original]
    row["createdAt"] = "2026-07-01T11:00:00+01:00"
    assert client.post("/api/data/restore", json=backup).status_code == 200
    restored = client.get("/api/data/export").json()["solutions"]
    assert any(s["createdAt"] == "2026-07-01T10:00:00Z" for s in restored)


def test_review_flag_requires_a_json_boolean_across_writes(client):
    backup = saved_work(client)
    patch = {"needsReview": "off"}
    assert client.patch("/api/problems/1/progress", json=patch).status_code == 422
    backup["progress"][0].update(patch)
    for path in ("restore/preview", "restore"):
        assert client.post("/api/data/" + path, json=backup).status_code == 422
    payload = {
        "id": str(uuid4()),
        "progress": [{"problemId": 1, **patch}],
        "practices": [],
        "solutions": [],
    }
    assert client.post("/api/browser-import", json=payload).status_code == 422
    assert client.get("/api/data/export").json()["progress"][0]["needsReview"] is True
