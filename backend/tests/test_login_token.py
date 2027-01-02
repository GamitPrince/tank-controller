"""The login trigger and the token check together (S-199): what Cognito's trigger puts into the
token is what ``tankapi.auth`` reads. Cognito itself is played by this file."""

import importlib.util
from pathlib import Path
from typing import Any

import access_tokens as tokens
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from tankapi import auth

TRIGGER_FILE = Path(__file__).parents[2] / "infrastructure" / "cognito" / "pre_token_trigger.py"


def trigger(event: dict[str, Any]) -> dict[str, Any]:
    spec = importlib.util.spec_from_file_location("pre_token_trigger", TRIGGER_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.handler(event, None)


def caller(
    groups: list[str], customer: str | None, limit: str | None = "all", **metadata: str
) -> auth.Caller:
    """Signs in a user of these groups: the trigger's claims go into the access token."""
    attributes = {"sub": "user-1", "email": "user@example.com"}
    if customer is not None:
        attributes[auth.CUSTOMER_CLAIM] = customer
    if limit is not None:
        attributes[auth.LIMIT_CLAIM] = limit
    answer = trigger(
        {
            "version": "2",
            "triggerSource": "TokenGeneration_Authentication",
            "request": {
                "userAttributes": attributes,
                "groupConfiguration": {"groupsToOverride": groups},
                "clientMetadata": metadata,
            },
            "response": {"claimsAndScopeOverrideDetails": None},
        }
    )
    details = answer["response"]["claimsAndScopeOverrideDetails"]["accessTokenGeneration"]
    # Without the trigger's claims the token has no customer and no limit, as Cognito's own.
    claims = {auth.CUSTOMER_CLAIM: None, auth.LIMIT_CLAIM: None} | details["claimsToAddOrOverride"]
    token = tokens.token(**claims, **{auth.GROUPS_CLAIM: groups or None})
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return auth.require_caller(tokens.settings(), credentials)


@pytest.mark.parametrize("role", ["operator", "maintenance", "admin"])
def test_a_customers_user_gets_the_role_and_the_customer(role: str) -> None:
    assert caller([role], "42") == auth.Caller("user-1", auth.Role(role), 42, None)


def test_our_own_staff_need_no_customer() -> None:
    staff = auth.Caller("user-1", auth.Role.SERVICE, None, None)
    assert caller(["service"], None, limit=None) == staff


def test_a_limit_reaches_the_backend_as_it_was_written() -> None:
    limit = auth.Limit(frozenset({3, 7}), frozenset({12}))
    assert caller(["operator"], "42", "plants:3,7 tanks:12").limit == limit


@pytest.mark.parametrize("limit", [None, "", " ", "plants"])
def test_a_lost_or_damaged_limit_is_refused_and_not_filled_in(limit: str | None) -> None:
    with pytest.raises(HTTPException) as refused:
        caller(["operator"], "42", limit)
    assert refused.value.status_code == auth.HTTP_FORBIDDEN


@pytest.mark.parametrize(
    ("groups", "customer"),
    [
        (["operator"], None),
        (["operator"], ""),
        (["operator"], "abc"),
        (["operator", "admin"], "42"),
        (["operator", "service"], "42"),
        ([], "42"),
    ],
)
def test_no_customer_or_not_exactly_one_role_is_refused(
    groups: list[str], customer: str | None
) -> None:
    with pytest.raises(HTTPException) as refused:
        caller(groups, customer)
    assert refused.value.status_code == auth.HTTP_FORBIDDEN


def test_what_the_browser_sends_along_chooses_neither_customer_nor_limit() -> None:
    sent = {auth.CUSTOMER_CLAIM: "43", auth.LIMIT_CLAIM: "all"}
    found = caller(["operator"], "42", "tanks:12", **sent)
    assert (found.customer_id, found.limit) == (42, auth.Limit(frozenset(), frozenset({12})))
