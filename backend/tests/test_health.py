from importlib.metadata import version

import pytest
from fastapi.testclient import TestClient

from tankapi.main import app


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def test_health_reports_ok_and_the_installed_version(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": version("tankapi")}


def test_health_is_read_only(client: TestClient) -> None:
    response = client.post("/health")

    assert response.status_code == 405


def test_unknown_path_is_not_found(client: TestClient) -> None:
    response = client.get("/records")

    assert response.status_code == 404


def test_openapi_documents_get_paths_the_writes_and_the_version(client) -> None:
    schema = client.get("/openapi.json").json()

    assert schema["info"]["version"] == version("tankapi")
    assert set(schema["paths"]) == {
        "/health",
        "/v1/plants",
        "/v1/devices/{device_id}/readings",
        "/v1/devices/{device_id}/latest",
        "/v1/devices/{device_id}/claim",
        "/v1/tanks/{tank_id}/alarms",
        "/v1/tanks/{tank_id}/config-changes",
        "/v1/tanks/{tank_id}/readings/minutes",
        "/v1/tanks/{tank_id}/readings.csv",
        "/v1/tanks/{tank_id}/level/history",
        "/v1/alarms/{event_id}/acknowledgement",
        "/v1/tanks/{tank_id}/alarm-thresholds",
        "/v1/tanks/{tank_id}/level-configuration",
        "/v1/plants/{plant_id}/limits",
        "/v1/tanks/{tank_id}/limits",
    }
    # The writes are cloud records only (S-093, S-102, S-103, S-119, S-120); the rest only read.
    methods = {path: set(found) for path, found in schema["paths"].items()}
    assert methods.pop("/v1/devices/{device_id}/claim") == {"post"}
    assert methods.pop("/v1/alarms/{event_id}/acknowledgement") == {"post"}
    assert methods.pop("/v1/tanks/{tank_id}/alarm-thresholds") == {"get", "put"}
    assert methods.pop("/v1/tanks/{tank_id}/level-configuration") == {"get", "put"}
    assert methods.pop("/v1/plants/{plant_id}/limits") == {"get", "post"}
    assert methods.pop("/v1/tanks/{tank_id}/limits") == {"get", "post"}
    assert all(found == {"get"} for found in methods.values())
