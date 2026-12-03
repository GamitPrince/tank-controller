# S-119: Device claim flow endpoint

**Story ID:** S-119  
**Title:** Device claim flow endpoint  
**Goal:** Implement the backend endpoint for a customer admin to claim a device via QR code and assign it to a tank, as part of Phase 1 device provisioning.  
**Phase:** Phase 1 (ADR-0005, ADR-0008)  
**Components:** `backend/tankapi/`  
**Review:** One non-author collaborator; no EE approval needed  

## Decisions already made

- ADR-0005: QR code carries **device ID only**; an admin claims it once and assigns it to a tank.
- ADR-0008: Multi-tenant isolation: customer > plant > tank > device.
- S-074: Device, tank, plant, customer tables and ownership logic exist.
- S-075, S-076: Token check, role and customer extraction from Cognito token are in place.

## Files to create or change

- **Create:** `backend/tankapi/claim.py` — `claim_device` function and `/v1/devices/{device_id}/claim` endpoint.
- **Modify:** `backend/tankapi/db.py` — Add `tank_id` (FK to Tank) and `claimed_at` (datetime) to Device model if not present.
- **Modify:** `backend/tankapi/main.py` — Register the claim endpoint.
- **Create:** `backend/tests/test_claim.py` — Unit tests for claim logic and idempotence.

## Interfaces touched

- **New:** `POST /v1/devices/{device_id}/claim` — Links a device to a customer and tank.
  - **Request:** `device_id` (URL), `tank_id` (body or query).
  - **Response:** 200 OK, device object with `claimed_at` timestamp.
  - **Error:** 400 (bad input), 401 (not authenticated), 403 (customer mismatch or not owner of tank), 404 (device or tank not found).

## Acceptance criteria

1. **Claim a device:** A device is linked to a customer and tank; `claimed_at` is set to the server time.
2. **Idempotence:** Calling the endpoint twice with the same device and tank succeeds both times; second call returns 200 (no error), no duplicate rows, `claimed_at` unchanged.
3. **Multi-tenant isolation:** A customer's admin cannot claim a device or tank owned by another customer; endpoint returns 403.
4. **Ownership check:** Verify the calling customer owns the target tank before linking the device.
5. **Device not found:** If device does not exist, return 404.
6. **Tank not found:** If tank does not exist or is not owned by the customer, return 404 or 403 appropriately.

## Test plan

- **Mock database:** Use pytest with SQLAlchemy in-memory database or mock session.
- **Unit tests:**
  - Device is claimed to tank and customer.
  - Same device claimed twice is idempotent (second call succeeds, no error).
  - Different customer cannot claim another customer's device (403).
  - Cannot claim device to tank owned by different customer (403).
  - Device not found returns 404.
  - Tank not found returns 404.
- **Coverage:** 80%+.

## Out of scope

- QR code generation or display.
- Dashboard UI for the claim flow.
- Device certificate provisioning (handled elsewhere, e.g., secure boot and device-side provisioning).
- Claiming updates `device.claimed_at` if already claimed (is overwritten); the UI does not show or update this field in Phase 1.

## Open questions

None. ADRs and existing implementation provide all decisions.

## PR checklist notes

- Branch: `feature/S-119-device-claim`
- PR title: `feat(dashboard): Device claim flow endpoint (S-119)`
- Link issue: `Closes #243`
- Checklist: EE approval N/A (backend only); bench test N/A (local backend); all other items `[x]`.
