"""The engines' connections: how many, replaced when closed, and silent about rows (S-198)."""

import asyncio
import re
import time
from collections.abc import Iterator
from pathlib import Path
from threading import Thread

import access_tokens
import httpx2
import pytest
import uvicorn
from sqlalchemy import Engine, create_engine, event, insert, pool, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from test_audit import RANGE, STAFF, entries, store_scan

from tankapi import auth, session
from tankapi.db import DeviceRow, ScanRow
from tankapi.main import app

pytestmark = pytest.mark.postgres

BACKEND = Path(__file__).parents[1]
# Both versions of each part run while a new one replaces the old one (S-198).
WEB_CONTAINERS, CONSUMERS, AUDIT_COPIES = 2 * 2, 2, 2
# More requests at the same time than the server has worker threads (40).
BURST = 100


@pytest.fixture
def web(engine: Engine, database_url: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    """The engine of the web API itself, on the migrated database."""
    monkeypatch.setenv(session.DATABASE_URL_VARIABLE, database_url)
    yield session.get_engine()
    session.get_engine().dispose()
    session._engine_for.cache_clear()


def test_all_containers_together_stay_below_the_limit_of_the_login() -> None:
    login = (BACKEND / "sql" / "backend-login.sql").read_text(encoding="utf-8")
    [limit] = re.findall(r"CONNECTION LIMIT (\d+)", login)
    most = WEB_CONTAINERS * session.WEB_CONNECTIONS + CONSUMERS + AUDIT_COPIES
    assert most < int(limit)


@pytest.fixture
def address(web: Engine) -> Iterator[str]:
    """The web API behind a real server: only that has one event loop and its 40 threads."""
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    server = uvicorn.Server(uvicorn.Config(app, port=0, log_level="error"))
    thread = Thread(target=server.run)
    thread.start()
    while not server.started:
        assert thread.is_alive()
        time.sleep(0.05)
    port = server.servers[0].sockets[0].getsockname()[1]
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join()
    app.dependency_overrides.clear()


def test_many_staff_requests_at_once_share_the_few_connections(web: Engine, address: str) -> None:
    """More than there are threads, and each also writes an audit entry."""
    store_scan(web)
    opened = []
    event.listen(web, "connect", lambda *_: opened.append(1))
    web.pool._timeout = 5  # instead of 30 s, so that requests blocking each other fail soon

    async def burst() -> list[int]:
        every = httpx2.Limits(max_connections=BURST)
        async with httpx2.AsyncClient(base_url=address, timeout=60, limits=every) as client:
            headers = access_tokens.bearer(**STAFF)
            url = "/v1/devices/DEV-A/readings"
            requests = [client.get(url, params=RANGE, headers=headers) for _ in range(BURST)]
            return [answer.status_code for answer in await asyncio.gather(*requests)]

    assert asyncio.run(burst()) == [200] * BURST
    assert len(entries(web)) == BURST
    assert len(opened) <= session.WEB_CONNECTIONS


def test_a_staff_request_never_holds_two_connections(web: Engine, address: str) -> None:
    store_scan(web)
    in_use = [0]
    event.listen(web, "checkout", lambda *_: in_use.append(in_use[-1] + 1))
    event.listen(web, "checkin", lambda *_: in_use.append(in_use[-1] - 1))
    url, headers = f"{address}/v1/devices/DEV-A/readings", access_tokens.bearer(**STAFF)

    assert httpx2.get(url, params=RANGE, headers=headers).status_code == 200
    assert in_use == [0, 1, 0, 1, 0]


def test_every_endpoint_shares_the_one_limit() -> None:
    for source in (BACKEND / "tankapi").glob("*.py"):
        if source.name != "session.py":
            assert "get_session" not in source.read_text(encoding="utf-8"), source.name


def test_a_connection_the_database_closed_is_replaced(web: Engine, database_url: str) -> None:
    if web.dialect.name != "postgresql":
        pytest.skip("SQLite has no server that could close one")
    with Session(web) as db:
        before = db.scalar(text("SELECT pg_backend_pid()"))
    other = create_engine(database_url, poolclass=pool.NullPool)
    with other.connect() as db:
        assert db.scalar(text("SELECT pg_terminate_backend(:pid)"), {"pid": before})

    with Session(web) as db:
        assert db.scalar(text("SELECT pg_backend_pid()")) != before


@pytest.mark.parametrize(
    ("row", "fault"),
    [
        (DeviceRow(device_id="SECRET-1"), "unique|UNIQUE"),
        (ScanRow(device_id="SECRET-1", boot_id=b"SECRET", sequence=-4242), "constraint"),
    ],
)
def test_an_error_does_not_quote_the_refused_row(web: Engine, row: object, fault: str) -> None:
    """PostgreSQL names the whole row in its DETAIL line."""
    table = type(row)
    values = {key: value for key, value in vars(row).items() if not key.startswith("_")}
    with Session(web) as db:
        db.execute(insert(DeviceRow).values(device_id="SECRET-1"))
        with pytest.raises(IntegrityError, match=fault) as caught:
            db.execute(insert(table).values(**values))
    # A log line has both: our error, and the driver's that it came from.
    logged = f"{caught.value} {caught.value.__cause__}"
    assert "SECRET" not in logged and "4242" not in logged
