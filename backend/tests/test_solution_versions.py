from uuid import uuid4

import pytest
from test_api import DRAFT, login


def backup_solution(client, version):
    backup = client.get("/api/data/export").json()
    backup["solutions"] = [
        {
            **DRAFT,
            "id": str(uuid4()),
            "problemId": 1,
            "version": version,
            "createdAt": "2026-12-01T12:00:00Z",
            "updatedAt": "2026-12-01T12:00:00Z",
        }
    ]
    return backup


@pytest.mark.parametrize("version", [-1, 0, 2147483648])
def test_invalid_restored_version_cannot_poison_saved_work(client, version):
    login(client)
    backup = backup_solution(client, version)
    before = client.get("/api/data/export").json()
    for endpoint in ["/api/data/restore/preview", "/api/data/restore"]:
        assert client.post(endpoint, json=backup).status_code == 422
    after = client.get("/api/data/export").json()
    assert after["solutions"] == before["solutions"]


def test_exhausted_restored_version_rejects_edit_without_server_error(client):
    login(client)
    backup = backup_solution(client, 2147483647)
    assert client.post("/api/data/restore", json=backup).status_code == 200
    entry = backup["solutions"][0]
    path = f"/api/problems/1/solutions/{entry['id']}"
    assert (
        client.put(
            path,
            json={
                **DRAFT,
                "thoughts": "Keep changed work",
                "version": entry["version"],
            },
        ).status_code
        == 409
    )
    assert (
        client.get("/api/problems/1/solutions").json()[0]["thoughts"]
        == DRAFT["thoughts"]
    )
    # An unchanged retry never needs to increment the exhausted version.
    assert (
        client.put(path, json={**DRAFT, "version": entry["version"]}).status_code == 200
    )
