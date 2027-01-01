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


def caller(groups: list[str], customer: str | None, **metadata: str) -> auth.Caller:
    """Signs in a user of these groups: the trigger's claims go into the access token."""
    attributes = {"sub": "user-1", "email": "user@example.com"}
    if customer is not None:
        attributes[auth.CUSTOMER_CLAIM] = customer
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
    # Without the trigger's claim the token has no customer, as Cognito's own has none.
    claims = {auth.CUSTOMER_CLAIM: None} | details["claimsToAddOrOverride"]
    token = tokens.token(**claims, **{auth.GROUPS_CLAIM: groups or None})
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return auth.require_caller(tokens.settings(), credentials)


@pytest.mark.parametrize("role", ["operator", "maintenance", "admin"])
def test_a_customers_user_gets_the_role_and_the_customer(role: str) -> None:
    assert caller([role], "42") == auth.Caller("user-1", auth.Role(role), 42)


def test_our_own_staff_need_no_customer() -> None:
    assert caller(["service"], None) == auth.Caller("user-1", auth.Role.SERVICE, None)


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


def test_what_the_browser_sends_along_does_not_choose_the_customer() -> None:
    assert caller(["operator"], "42", **{auth.CUSTOMER_CLAIM: "43"}).customer_id == 42
