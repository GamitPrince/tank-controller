"""The database engines, and the session behind the HTTP endpoints (S-072).

The database URL comes from the ``TANKAPI_DATABASE_URL`` environment variable,
the same one the migrations read, so no URL is written in the repository. One
engine is built per URL and kept for the life of the process.

The login ``tankapi_app`` may have 20 connections. Every engine is made by
:func:`make_engine` with its own limit, so that all containers together stay below it, also
while a new version replaces the old one (S-198 has the sum).
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy import Engine, ExceptionContext, create_engine, event, make_url
from sqlalchemy.orm import Session

DATABASE_URL_VARIABLE = "TANKAPI_DATABASE_URL"
# At most, for one container of the web API: for two requests, and one more for audit entries.
WEB_CONNECTIONS = 3
WEB_SESSIONS = WEB_CONNECTIONS - 1
CONNECT_TIMEOUT_S = 10


def make_engine(url: str, connections: int) -> Engine:
    """An engine that never opens more than ``connections`` at the same time."""
    is_postgres = make_url(url).get_backend_name() == "postgresql"
    # pre_ping: a connection the server closed meanwhile is replaced, not an error.
    # hide_parameters: an error in the log must not quote plant data.
    engine = create_engine(
        url,
        pool_size=connections,
        max_overflow=0,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": CONNECT_TIMEOUT_S} if is_postgres else {},
    )
    event.listen(engine, "handle_error", _without_row)
    return engine


def _without_row(context: ExceptionContext) -> None:
    """Take out PostgreSQL's DETAIL line, which quotes the row that was refused (S-198)."""
    error = context.original_exception
    summary = getattr(getattr(error, "diag", None), "message_primary", None)
    if summary is None:
        return
    error.args = (summary,)
    if context.sqlalchemy_exception is not None:
        context.sqlalchemy_exception.args = (f"({type(error).__name__}) {summary}",)


@lru_cache(maxsize=1)
def _engine_for(url: str) -> Engine:
    return make_engine(url, WEB_CONNECTIONS)


def get_engine() -> Engine:
    """The engine for ``TANKAPI_DATABASE_URL``; a missing URL is a server error."""
    url = os.environ.get(DATABASE_URL_VARIABLE)
    if not url:
        raise RuntimeError(f"{DATABASE_URL_VARIABLE} is not set")
    return _engine_for(url)


def get_session(engine: Annotated[Engine, Depends(get_engine)]) -> Iterator[Session]:
    """One session per request, closed before the response is sent."""
    with Session(engine) as session:
        yield session


# What every endpoint asks for; the limit counts for all of them only through this one object.
# A request waits for its turn without holding a worker thread. Otherwise waiting requests could
# take every thread, and those with a connection would have none left to finish in. A turn ends
# before the response is sent, so that a slow reader does not keep it.
SessionDependency = Annotated[
    Session, Depends(get_session, scope="function", max_concurrency=WEB_SESSIONS)
]
