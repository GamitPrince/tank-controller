"""Pre-token-generation V2 trigger for the tank-ai-users pool.

Cognito fires this Lambda before issuing every token.  The trigger
injects ``custom:customer_id`` into the **access** token so
``tankapi.auth.require_caller`` (S-075, S-076) can read it.

``cognito:groups`` is added to the access token automatically by Cognito
whenever the user belongs to a group; this Lambda does not touch it.

Service users have no customer, so the claim is omitted when the
attribute is absent or empty.
"""


def handler(event: dict, context: object) -> dict:
    user_attrs = event.get("request", {}).get("userAttributes", {})
    customer_id = user_attrs.get("custom:customer_id", "")

    claims_to_add = {}
    if customer_id:
        claims_to_add["custom:customer_id"] = customer_id

    event.setdefault("response", {})
    event["response"]["claimsAndScopeOverrideDetails"] = {
        "accessTokenGeneration": {
            "claimsToAddOrOverride": claims_to_add,
        }
    }
    return event
