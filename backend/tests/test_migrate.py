"""The database step (S-197): ``python -m tankapi.migrate``.

Roles belong to the whole server, so the tests on PostgreSQL run the SQL files with names of
their own in place of ours, and drop those roles afterwards. That needs a superuser, as in
CI; with a lesser login they are skipped. TEST DATA ONLY: every password here is made up.
"""

import base64
import hashlib
import hmac
import logging
import os
import socket
import subprocess
import sys
import threading
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from conftest import (
    ALEMBIC_INI,
    POSTGRES,
    TEST_DATABASE_URL_VARIABLE,
    alembic_config,
    has_timescale,
    pause_timescale_policies,
)
from sqlalchemy import Engine, create_engine, make_url, pool, text
from sqlalchemy.exc import DBAPIError
from test_backend_role import EXPECTED, held

from tankapi import migrate

OWNER, APP, BACKEND = "tankai_test_owner", "tankai_test_app", "tankai_test_backend"
OWNER_PASSWORD = "made-up-owner-password"
HEAD = ScriptDirectory.from_config(Config(ALEMBIC_INI)).get_current_head()
PASSWORD, NEW_PASSWORD = "made-up 1%{'\"\\", "made-up-app-password-2"
SETTINGS = {
    "PGHOST": "db.example.com",
    "PGPORT": "5432",
    "PGDATABASE": "tankapi",
    "PGUSER": "owner",
    "PGPASSWORD": OWNER_PASSWORD,
    "TANKAPI_APP_PASSWORD": PASSWORD,
}
ON_POSTGRES = pytest.mark.parametrize("dialect", [POSTGRES])
LOGINS = (
    "SELECT rolname, rolcanlogin, rolconnlimit, rolconfig, rolsuper OR rolcreatedb OR"
    " rolcreaterole FROM pg_roles WHERE rolname IN (:app, :backend) ORDER BY rolname"
)
MEMBERS = (
    "SELECT member::regrole::text, inherit_option, set_option, admin_option"
    " FROM pg_auth_members WHERE roleid = CAST(:backend AS regrole) ORDER BY 1, 4"
)


def test_a_missing_setting_is_named_and_no_value_is_shown() -> None:
    given = SETTINGS | {"PGHOST": "", "TANKAPI_APP_PASSWORD": ""}
    with pytest.raises(SystemExit, match="not set: PGHOST, TANKAPI_APP_PASSWORD$"):
        migrate.main(given)


@pytest.mark.parametrize("password", ["made-up\n", "made-up-é"])
def test_a_password_that_could_lock_the_backend_out_is_refused(password: str) -> None:
    with pytest.raises(SystemExit) as refused:
        migrate.main(SETTINGS | {"TANKAPI_APP_PASSWORD": password})
    assert "made-up" not in str(refused.value)


def test_the_way_to_another_machine_is_encrypted_and_checked() -> None:
    assert migrate.connection_settings(SETTINGS)["sslmode"] == "verify-full"
    for mode in ("require", "verify-ca", "prefer", "disable"):
        with pytest.raises(SystemExit, match="must be verify-full"):
            migrate.main(SETTINGS | {"PGSSLMODE": mode})
    local = SETTINGS | {"PGHOST": "localhost"}
    assert migrate.connection_settings(local)["sslmode"] == "verify-full"
    assert migrate.connection_settings(local | {"PGSSLMODE": "disable"})["sslmode"] == "disable"


def test_a_failed_start_shows_no_password() -> None:
    # The whole process, so that its last words count too. This server hangs up at once.
    with socket.create_server(("127.0.0.1", 0)) as server:
        threading.Thread(target=lambda: server.accept()[0].close(), daemon=True).start()
        port = str(server.getsockname()[1])
        environ = os.environ | SETTINGS | {"PGHOST": "127.0.0.1", "PGPORT": port}
        step = [sys.executable, "-m", "tankapi.migrate"]
        done = subprocess.run(step, env=environ, capture_output=True, text=True, timeout=60)
    assert done.returncode != 0
    assert f"port {port} failed" in done.stderr
    assert OWNER_PASSWORD not in done.stdout + done.stderr
    assert PASSWORD not in done.stdout + done.stderr


@pytest.fixture
def roles() -> Iterator[None]:
    """An owner that is no superuser, as on Tiger Cloud. Set up before the test's database, so
    that all three roles are dropped after it."""
    url = os.environ.get(TEST_DATABASE_URL_VARIABLE)
    if not url:
        pytest.skip(f"{TEST_DATABASE_URL_VARIABLE} is not set")
    server = create_engine(url, isolation_level="AUTOCOMMIT", poolclass=pool.NullPool)
    with server.connect() as db:
        if not db.scalar(text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")):
            pytest.skip("making roles needs a superuser: see backend/README.md")
        # Fails if it exists: a role that somebody else made is never used or dropped.
        db.execute(text(f"CREATE ROLE {OWNER} LOGIN CREATEROLE PASSWORD '{OWNER_PASSWORD}'"))
    yield
    with server.connect() as db:
        db.execute(text(f"DROP ROLE IF EXISTS {APP}, {BACKEND}, {OWNER}"))


@pytest.fixture
def admin(roles: None, database_url: str, tmp_path, monkeypatch) -> Iterator[Engine]:
    """The empty database as the superuser sees it; the environment is the step's."""
    url = make_url(database_url)
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.begin() as db:
        db.execute(text(f"ALTER DATABASE {url.database} OWNER TO {OWNER}"))
    for file in migrate.SQL_FOLDER.glob("*.sql"):
        script = file.read_text("utf-8")
        script = script.replace("tankapi_app", APP).replace("tankapi_backend", BACKEND)
        (tmp_path / file.name).write_text(script, "utf-8")
    monkeypatch.setattr(migrate, "SQL_FOLDER", tmp_path)
    monkeypatch.setattr(migrate, "APP_LOGIN", APP)
    given = {"PGHOST": url.host, "PGPORT": str(url.port or 5432), "PGDATABASE": url.database}
    local = {"PGUSER": OWNER, "PGSSLMODE": os.environ.get("PGSSLMODE", "disable")}
    for name, value in (SETTINGS | given | local).items():
        monkeypatch.setenv(name, value)
    yield engine
    if has_timescale(engine):
        pause_timescale_policies(engine)


def accepts(admin: Engine, password: str) -> bool:
    """Whether the server's scrambled form is this password's. CI's server lets everybody in
    without one, so logging in would show nothing."""
    with admin.connect() as db:
        query = text("SELECT rolpassword FROM pg_authid WHERE rolname = :app")
        kind, rounds, keys = db.scalar(query, {"app": APP}).split("$")
    assert kind == "SCRAM-SHA-256"
    count, salt = rounds.split(":")
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt), int(count))
    client_key = hmac.digest(salted, b"Client Key", "sha256")
    return base64.b64encode(hashlib.sha256(client_key).digest()).decode() == keys.split(":")[0]


def state(admin: Engine) -> tuple:
    names = {"app": APP, "backend": BACKEND}
    with admin.connect() as db:
        logins = [tuple(row) for row in db.execute(text(LOGINS), names)]
        members = [tuple(row) for row in db.execute(text(MEMBERS), names)]
        version = db.scalar(text("SELECT version_num FROM alembic_version"))
        return version, logins, members, held(db, BACKEND), held(db, APP)


def as_app() -> psycopg.Connection:
    return psycopg.connect(user=APP, password=os.environ["TANKAPI_APP_PASSWORD"])


@ON_POSTGRES
def test_an_empty_database_gets_everything_and_a_second_run_changes_nothing(
    admin: Engine, monkeypatch, caplog
) -> None:
    caplog.set_level(logging.DEBUG)
    with admin.begin() as db:
        # The server would scramble a plain password this old way, so a plain one would show.
        db.execute(text(f"ALTER ROLE {OWNER} SET password_encryption = 'md5'"))
    migrate.main()
    first = state(admin)
    version, logins, _, backend_rights, own_rights = first
    assert version == HEAD
    guard = ["statement_timeout=30s"]
    assert logins == [(APP, True, 20, guard, False), (BACKEND, False, -1, None, False)]
    assert backend_rights == EXPECTED
    assert not any(own_rights.values())
    assert accepts(admin, PASSWORD)

    monkeypatch.setenv("TANKAPI_APP_PASSWORD", NEW_PASSWORD)
    migrate.main()
    assert state(admin) == first
    assert accepts(admin, NEW_PASSWORD) and not accepts(admin, PASSWORD)
    assert "has its password and its rights" in caplog.text
    for secret in (OWNER_PASSWORD, PASSWORD, NEW_PASSWORD):
        assert secret not in caplog.text


@ON_POSTGRES
def test_a_step_that_failed_half_way_is_finished_by_the_next_one(admin: Engine) -> None:
    grants = migrate.SQL_FOLDER / "backend-role-grants.sql"
    good = grants.read_bytes()
    grants.write_bytes(good + b"SELECT * FROM no_such_table;")
    with pytest.raises(psycopg.errors.UndefinedTable):
        migrate.main()
    with admin.connect() as db:
        # The tables are there, and no login without rights or password is left behind.
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == HEAD
        assert db.execute(text(LOGINS), {"app": APP, "backend": BACKEND}).all() == []
    grants.write_bytes(good)
    migrate.main()
    ready = state(admin)
    assert ready[3] == EXPECTED

    # Now with everything in place: the rights and the password stay as they were.
    grants.write_bytes(good + b"SELECT * FROM no_such_table;")
    with pytest.raises(psycopg.errors.UndefinedTable):
        migrate.main(os.environ | {"TANKAPI_APP_PASSWORD": NEW_PASSWORD})
    assert state(admin) == ready
    assert accepts(admin, PASSWORD)


@ON_POSTGRES
def test_a_second_step_at_the_same_time_is_refused(admin: Engine) -> None:
    with (
        migrate.only_step(migrate.connection_settings(os.environ)),
        pytest.raises(SystemExit, match="another database step is running"),
    ):
        migrate.main()
    with admin.connect() as db:
        assert db.scalar(text("SELECT to_regclass('alembic_version')")) is None


@ON_POSTGRES
def test_a_running_backend_keeps_working(admin: Engine) -> None:
    migrate.main()
    with as_app() as backend:
        # In the middle of its work while the step runs.
        insert = "INSERT INTO daily_scan_counts VALUES ('DEV-A', %s, 1)"
        backend.execute(insert, [0])
        migrate.main(os.environ | {"TANKAPI_APP_PASSWORD": NEW_PASSWORD})
        backend.execute(insert, [86_400])
        backend.commit()
        assert backend.execute("SELECT count(*) FROM daily_scan_counts").fetchone() == (2,)
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            backend.execute("DELETE FROM daily_scan_counts")


@ON_POSTGRES
def test_a_new_migration_gives_up_on_a_table_in_use(admin: Engine, monkeypatch) -> None:
    url = migrate.URL.create("postgresql+psycopg").render_as_string()
    command.upgrade(alembic_config(url), "0013")
    monkeypatch.setattr(migrate, "LOCK_TIMEOUT", "500ms")
    with admin.begin() as busy:
        # Ends this one if the step waits for good, so that the test fails instead of hanging.
        busy.execute(text("SET LOCAL idle_in_transaction_session_timeout = '10s'"))
        busy.execute(text("SELECT count(*) FROM reading_samples"))
        with pytest.raises(DBAPIError, match="lock timeout"):
            migrate.main()
    with admin.connect() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == "0013"
    migrate.main()
    assert state(admin)[0] == HEAD


@ON_POSTGRES
@pytest.mark.parametrize(
    "by_hand",
    [
        f"CREATE ROLE {APP} LOGIN CREATEDB",
        f"CREATE ROLE {BACKEND} CREATEROLE",
        f"CREATE ROLE {APP} LOGIN IN ROLE pg_read_all_data",
    ],
)
def test_a_login_with_more_rights_is_refused(admin: Engine, by_hand: str) -> None:
    with admin.begin() as db:
        db.execute(text(by_hand))
    with pytest.raises(psycopg.errors.RaiseException, match="more rights than it may have"):
        migrate.main()


def test_the_names_in_the_sql_files_are_the_ones_the_step_uses() -> None:
    login = (migrate.SQL_FOLDER / "backend-login.sql").read_text("utf-8")
    assert f"CREATE ROLE {migrate.APP_LOGIN} LOGIN" in login
