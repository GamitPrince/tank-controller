# S-113: Cognito user pool, groups and pre-token-generation trigger

**Story ID:** S-113  
**GitHub issue:** #231  
**Component:** backend (dashboard scope in pr-policy)  
**Phase check:** Phase 1. Backend infrastructure; no firmware change, no hardware write path.  
**Review flags:** One non-author collaborator approval required. No safety paths touched.

---

## Goal

Create the Amazon Cognito user pool that the existing token-check code
(`backend/tankapi/auth.py`, S-075, S-076) is built to validate against, so
the backend can accept real Cognito tokens in a live environment.

---

## Decisions already made

- Login = Amazon Cognito Essentials (ADR-0008 decision 2).
- Backend checks every `/v1` request with `require_caller` (ADR-0008 decision 3).
- Roles: `operator`, `maintenance`, `admin`, `service` (ADR-0008 decision 3).
- Region: `ap-southeast-2` (matches IoT Core, ADR-0007).
- Outbound-only TLS; the browser never talks to the broker (ADR-0008).
- ADR-0007's three gates cleared (S-111 and the IoT Core PoC approved, free allowances
  only). No paid tier needed: 50,000 MAU free allowance on Cognito Essentials.
- No secrets in the repo (ADR-0005 rule 9). Pool ID and client ID are not secrets
  (they are in the JWT issuer URL and audience), but test-user passwords stay in
  `C:\Users\ENWS04 H\Tank-Ai\iot-credentials\cognito.env`, never committed.

---

## Decisions made in this story

1. **User pool name:** `tank-ai-users`.
2. **Username attribute:** email (users sign in with their email address).
3. **Custom attribute:** `custom:customer_id` — mutable string, the customer's
   integer ID as decimal digits; absent for service users. Matches the claim name
   `auth.py` reads (`CUSTOMER_CLAIM = "custom:customer_id"`).
4. **Groups:** `operator`, `maintenance`, `admin`, `service` — exact strings the
   role check in `auth.py` expects (`ROLES_BY_GROUP`).
5. **Pre-token-generation trigger:** V2 (`LambdaVersion V2_0`) so the Lambda can
   inject `custom:customer_id` into the **access** token as well as the ID token.
   `cognito:groups` is added automatically by Cognito whenever the user belongs to
   a group; no Lambda action needed for it.
6. **Lambda function name:** `tank-ai-pre-token` in `ap-southeast-2`. Source in
   `infrastructure/cognito/pre_token_trigger.py`; deployed from a zip via CLI.
7. **App client name:** `tank-ai-spa` with `USER_SRP_AUTH` and no client secret
   (SPA-compatible).
8. **Test users (one per group):** created by admin CLI, permanent passwords set
   immediately. All credentials go to
   `C:\Users\ENWS04 H\Tank-Ai\iot-credentials\cognito.env`, never committed.
9. **Admin-only sign-up:** `AllowAdminCreateUserOnly=true`; self-registration
   disabled.

---

## Files to create or change

| Path | Change |
|---|---|
| `docs/stories/S-113-cognito-user-pool.md` | This spec (new) |
| `infrastructure/cognito/pre_token_trigger.py` | Lambda handler source (new) |
| `backend/env.example` | Env variable template, no real values (new) |
| `CHANGELOG.md` | New entry under `[Unreleased]` |
| `docs/stories/README.md` | New row for S-113 |

No `backend/tankapi/` Python change needed: `auth.py` already reads
`TANKAPI_AUTH_ISSUER`, `TANKAPI_AUTH_CLIENT_ID` and `TANKAPI_AUTH_JWKS_URL` from
the environment.  
No Alembic migration.  
No CI change.

---

## AWS resources created (via CLI, not committed)

Credentials and pool/client IDs go to
`C:\Users\ENWS04 H\Tank-Ai\iot-credentials\cognito.env`.

```
TANKAPI_AUTH_ISSUER=https://cognito-idp.ap-southeast-2.amazonaws.com/<pool-id>
TANKAPI_AUTH_CLIENT_ID=<app-client-id>
TANKAPI_AUTH_JWKS_URL=https://cognito-idp.ap-southeast-2.amazonaws.com/<pool-id>/.well-known/jwks.json
```

### Deployment steps (reference)

```bash
# 1. IAM role for Lambda
aws iam create-role --role-name tank-ai-pre-token-role \
  --assume-role-policy-document '{
    "Version":"2012-10-17",
    "Statement":[{
      "Effect":"Allow",
      "Principal":{"Service":"lambda.amazonaws.com"},
      "Action":"sts:AssumeRole"
    }]
  }'
aws iam attach-role-policy --role-name tank-ai-pre-token-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

# 2. Lambda function (zip from infrastructure/cognito/pre_token_trigger.py)
aws lambda create-function --function-name tank-ai-pre-token \
  --runtime python3.12 --role <role-arn> \
  --handler pre_token_trigger.handler \
  --zip-file fileb://pre_token_trigger.zip \
  --region ap-southeast-2

# 3. Create user pool (without trigger first)
aws cognito-idp create-user-pool --pool-name tank-ai-users \
  --username-attributes email \
  --auto-verified-attributes email \
  --schema '[{"Name":"customer_id","AttributeDataType":"String","Mutable":true}]' \
  --admin-create-user-config AllowAdminCreateUserOnly=true \
  --policies 'PasswordPolicy={MinimumLength=12,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true,RequireSymbols=false}' \
  --region ap-southeast-2
# Record POOL_ID from the response.

# 4. Grant Cognito permission to invoke the Lambda
aws lambda add-permission --function-name tank-ai-pre-token \
  --statement-id cognito-invoke \
  --action lambda:InvokeFunction \
  --principal cognito-idp.amazonaws.com \
  --source-arn arn:aws:cognito-idp:ap-southeast-2:123456789012:userpool/<pool-id> \
  --region ap-southeast-2

# 5. Update pool to add V2 pre-token trigger
aws cognito-idp update-user-pool --user-pool-id <pool-id> \
  --lambda-config 'PreTokenGenerationConfig={LambdaArn=<lambda-arn>,LambdaVersion="V2_0"}' \
  --region ap-southeast-2

# 6. App client. Corrected in S-199: without --write-attributes, users may change every field,
#    also custom:customer_id, and so read another customer's data. Never leave it out.
aws cognito-idp create-user-pool-client --user-pool-id <pool-id> \
  --client-name tank-ai-spa \
  --no-generate-secret \
  --explicit-auth-flows ALLOW_USER_SRP_AUTH ALLOW_REFRESH_TOKEN_AUTH \
  --write-attributes name \
  --read-attributes email email_verified name custom:customer_id \
  --region ap-southeast-2
# Record CLIENT_ID from the response.

# 7. Groups
for GROUP in operator maintenance admin service; do
  aws cognito-idp create-group --user-pool-id <pool-id> --group-name "$GROUP" --region ap-southeast-2
done

# 8. Test users (passwords go to iot-credentials/cognito.env, not shown here)
# See acceptance criteria for the email convention.
```

---

## Interfaces touched

None. No change to `interfaces/signals-v1.yaml`, `records.cddl` or any shared schema.

---

## Acceptance criteria

1. `aws cognito-idp describe-user-pool --user-pool-id <id>` shows `pool-name: tank-ai-users` in `ap-southeast-2`.
2. `aws cognito-idp list-groups --user-pool-id <id>` shows all four groups: `operator`, `maintenance`, `admin`, `service`.
3. `aws cognito-idp describe-user-pool-client --user-pool-id <id> --client-id <cid>` shows no client secret and `ALLOW_USER_SRP_AUTH` in `ExplicitAuthFlows`.
4. `aws cognito-idp list-users --user-pool-id <id>` shows four test users, one per group.
5. `aws lambda get-function --function-name tank-ai-pre-token` shows `State: Active`.
6. The pool's pre-token-generation config shows the V2 Lambda ARN:
   `aws cognito-idp describe-user-pool --user-pool-id <id> | grep PreTokenGenerationConfig`.
7. `backend/env.example` exists and documents `TANKAPI_AUTH_ISSUER`,
   `TANKAPI_AUTH_CLIENT_ID` and `TANKAPI_AUTH_JWKS_URL` (no real values).
8. The backend's existing auth tests all pass: `cd backend && python -m pytest tests/test_auth.py -v`
   (they use a mock JWKS and make no network call, so they pass without pool access).
9. `C:\Users\ENWS04 H\Tank-Ai\iot-credentials\cognito.env` holds the real pool ID,
   client ID, JWKS URL and test-user credentials — not committed.

---

## Test plan

- All acceptance criteria above verified manually against the live pool.
- `python -m pytest tests/test_auth.py -v` in `backend/` — passes, since tests
  mock the JWKS and make no network call.
- Smoke test: obtain a token for each test user with
  `aws cognito-idp initiate-auth --auth-flow USER_SRP_AUTH --client-id <cid>
  --auth-parameters USERNAME=<email>,SRP_A=<srp>` or the Cognito hosted UI,
  decode it with `python -m jwt`, and confirm:
  - `cognito:groups` contains exactly the user's group
  - `custom:customer_id` is present and correct for non-service users
  - `token_use` is `access`

---

## Out of scope

- Daily S3 Object Lock copy of the audit trail (separate story, ADR-0008 decision 4).
- Cognito hosted UI or custom domain.
- Terraform for the pool (Terraform stories come later; this pool is created by CLI).
- Dashboard sign-in screen (P1-21, P1-22 — GamitPrince).
- Per-plant and per-tank user limits.
- Password reset or email verification flows (no MX record on `tank-ai.test`).

---

## Open questions

None; all decisions above are confirmed.

---

## PR checklist notes

- [ ] Title: `feat(dashboard): Cognito user pool, groups and pre-token trigger (S-113)`
- [ ] `Closes #231`
- [ ] No secrets or private keys committed.
- [ ] `backend/env.example` reviewed: no real pool ID or test credentials.
- [ ] `CHANGELOG.md` updated.
- [ ] `docs/stories/README.md` updated.
- [ ] `python -m pytest tests/test_auth.py -v` passes (no network needed).
