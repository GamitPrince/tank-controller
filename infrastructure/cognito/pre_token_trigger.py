"""Pre-token-generation V2 trigger for the tank-ai-users pool.

Cognito fires this Lambda before issuing every token.  The trigger
injects ``custom:customer_id`` and ``custom:access_limit`` (S-221) into
the **access** token so ``tankapi.auth.require_caller`` can read them.

``cognito:groups`` is added to the access token automatically by Cognito
whenever the user belongs to a group; this Lambda does not touch it.

Both are copied as they are, and omitted when the attribute is absent or
empty. Never fill in a missing limit here: the backend refuses a token
without one, so that a lost limit does not open the whole customer.
"""

COPIED = ("custom:customer_id", "custom:access_limit")


def handler(event: dict, context: object) -> dict:
    user_attrs = event.get("request", {}).get("userAttributes", {})
    claims_to_add = {name: user_attrs[name] for name in COPIED if user_attrs.get(name)}

    event.setdefault("response", {})
    event["response"]["claimsAndScopeOverrideDetails"] = {
        "accessTokenGeneration": {
            "claimsToAddOrOverride": claims_to_add,
        }
    }
    return event
