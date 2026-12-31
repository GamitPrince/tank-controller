"""The database step (S-197, design in S-196): bring a database to the state the backend needs.

``python -m tankapi.migrate``, run as the owner of the tables, can be repeated at any time:

1. ``alembic upgrade head``, all missing migrations in one transaction.
2. In one more transaction: the login ``tankapi_app`` (``backend-login.sql``), its password,
   and the rights (``backend-role-grants.sql``). A running backend never sees them missing.

A step that failed half way is finished by the next one. Two at once are refused.

The owner's address and password are the driver's own settings (``PGHOST``, ``PGPASSWORD`` and
so on), so there is no URL with a password in it that an error or a log line could show. The
password of ``tankapi_app`` leaves this process only in scrambled form (SCRAM-SHA-256).
"""

from __future__ import annotations

import logging
import os
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import URL

log = logging.getLogger(__name__)

BACKEND_FOLDER = Path(__file__).parents[1]
ALEMBIC_INI = BACKEND_FOLDER / "alembic.ini"
SQL_FOLDER = BACKEND_FOLDER / "sql"
APP_LOGIN = "tankapi_app"
ENV_APP_PASSWORD = "TANKAPI_APP_PASSWORD"
ENV_SSL_MODE = "PGSSLMODE"
VERIFIED = "verify-full"
SAME_MACHINE = {"localhost", "127.0.0.1", "::1"}
# PGPASSWORD is not here: on a developer's PC the password file has it.
REQUIRED = ("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", ENV_APP_PASSWORD)
# A table that is in use stops the step instead of making everybody wait behind it.
LOCK_TIMEOUT = "10s"
# For a server that does not answer at all; the driver alone would wait two minutes.
CONNECT_TIMEOUT_S = "15"
# Any number, as long as nothing else in this database locks with it.
STEP_LOCK = 197_000_001


def connection_settings(environ: Mapping[str, str]) -> dict[str, str]:
    """What the driver does not read by itself; stops at a setting that cannot be right."""
    if missing := [name for name in REQUIRED if not environ.get(name)]:
        raise SystemExit(f"the database step cannot start, not set: {', '.join(missing)}")
    password = environ[ENV_APP_PASSWORD]
    # Another letter could reach the server in another encoding when the backend logs in, and
    # a line break copied along would lock it out.
    if not (password.isascii() and password.isprintable()):
        raise SystemExit(f"{ENV_APP_PASSWORD} may hold plain letters, digits and signs only")
    mode = environ.get(ENV_SSL_MODE) or VERIFIED
    if mode != VERIFIED and environ["PGHOST"] not in SAME_MACHINE:
        raise SystemExit(f"{ENV_SSL_MODE} must be {VERIFIED} for a server on another machine")
    return {
        "sslmode": mode,
        "connect_timeout": CONNECT_TIMEOUT_S,
        "options": f"-c lock_timeout={LOCK_TIMEOUT}",
    }


@contextmanager
def only_step(settings: dict[str, str]) -> Iterator[psycopg.Connection]:
    """A connection that keeps a second step on the same database out while it is open."""
    with psycopg.connect(**settings, autocommit=True) as connection:
        taken = connection.execute("SELECT pg_try_advisory_lock(%s)", [STEP_LOCK]).fetchone()
        if taken != (True,):
            raise SystemExit("another database step is running on this database; nothing changed")
        yield connection


def upgrade(settings: dict[str, str]) -> None:
    """``alembic upgrade head`` with the same settings."""
    url = URL.create("postgresql+psycopg", query=settings).render_as_string()
    config = Config(ALEMBIC_INI)
    # The configuration reads a single % as the start of a placeholder.
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(config, "head")


def prepare_login(connection: psycopg.Connection, password: str) -> None:
    """The login, its password and its rights: all of it or nothing."""
    with connection.transaction():
        connection.execute((SQL_FOLDER / "backend-login.sql").read_bytes())
        scrambled = connection.pgconn.encrypt_password(
            password.encode(), APP_LOGIN.encode(), b"scram-sha-256"
        )
        connection.execute(
            sql.SQL("ALTER ROLE {} PASSWORD {}").format(
                sql.Identifier(APP_LOGIN), sql.Literal(scrambled.decode())
            )
        )
        connection.execute((SQL_FOLDER / "backend-role-grants.sql").read_bytes())


def main(environ: Mapping[str, str] = os.environ) -> None:
    """Prepare the database that the environment names, once."""
    logging.basicConfig(level=logging.INFO)
    settings = connection_settings(environ)
    with only_step(settings) as connection:
        upgrade(settings)
        log.info("The tables are at the newest version.")
        prepare_login(connection, environ[ENV_APP_PASSWORD])
    log.info("The login %s has its password and its rights.", APP_LOGIN)


if __name__ == "__main__":  # pragma: no cover
    main()
