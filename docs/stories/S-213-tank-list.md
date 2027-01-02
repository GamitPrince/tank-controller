# S-213: A user sees the list of their own plants and tanks

- **Story ID:** S-213 (issue #449). Points: 2
- **Status:** built on 1 Jan 2027; the tech lead approved publishing it on 2 Jan 2027
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `infrastructure/` and `.github/` are not changed

## Goal

The dashboard can ask the backend which plants and tanks the signed-in user may see. Today it shows one tank from its settings file, so a user of a second customer would only see "Tank or device not found" (found in S-204).

## Phase check

Phase 1, read-only. One `GET`; nothing is written except the audit entry for our own staff, and nothing is sent to a device. Nothing is deployed and there is no customer yet.

## Decisions already made

- **ADR-0007 decision 2:** customer > plant > tank > device; customers never see each other's data.
- **ADR-0008 decision 3:** the backend checks every request. Our own staff (`service`) may see every customer, and each access is recorded.
- **S-078, S-091:** every role of a customer reads that customer's data; `service` is never limited in reading.
- **S-073, S-074:** a device is on the tank of its assignment without an end.

## The endpoint

`GET /v1/plants?limit=<n>`

```json
{
  "plants": [
    {
      "id": 1, "customer_id": 10, "name": "North",
      "tanks": [
        {"id": 11, "name": "Tank 11", "device_ids": ["DEV-A"]},
        {"id": 12, "name": "Tank 12", "device_ids": []}
      ]
    }
  ],
  "more": false
}
```

**Other addresses:** `GET /v1/tanks`, a flat list, repeats the plant on every tank and has no place for a plant without tanks.
`GET /v1/me/plants` names the user, but every `/v1` address already answers for the caller, and no other one is written so.

| Caller | Gets |
|---|---|
| Operator, maintenance, admin | The plants of their own customer |
| The same, when the customer has no plants or is unknown | 200 with an empty list |
| `service` | Every customer's plants; the request is in the audit table |

- A plant without tanks and a tank without a device are listed. A device that moved away is not shown with its old tank.
- **Order:** customer, plant, tank, each by number. A new name does not change it.
- **Size:** `limit` counts the tanks, and a plant without tanks as one; at most 1000, which is also the default. `more` says that the list was cut, as in the alarm history. Always two database queries.

## Limited to some plants or tanks

ADR-0008 decision 3 allows it, but it **does not exist in the code**: the token and `Caller` carry a customer and a role only, and S-076 left it out. It is not built here. For this list it belongs in one function, `_visible` in `plants.py`. **That does not cover the other endpoints:** each checks the customer itself, and the limit must be added there as well, above all in `tank_visible` and `caller_windows`. Hiding a tank in this list alone would protect nothing.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/plants.py` (new), `main.py` | The endpoint |
| `backend/tests/test_plants.py` (new), `test_backend_role.py`, `test_health.py` | The rules below; the endpoint as the restricted role; the list of all addresses |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None in `interfaces/`. One new endpoint. No migration, no new database right and no new setting.

## Acceptance criteria

1. Each customer role gets exactly its own customer's plants and tanks; another customer's never appear.
2. A plant without tanks, a tank without a device and a customer without plants are answered as above.
3. A device is shown only with the tank it is on now, also after a move within the customer or to another one.
4. `service` gets every plant, and the request is recorded.
5. The order is fixed, the limit works, and a full list takes two queries.
6. The endpoint works as the restricted database role.
7. Each rule, broken on purpose, makes a test fail. Coverage at least 80 %.

## Test plan

pytest on SQLite, and on the local PostgreSQL 18 with TimescaleDB as `tankai_dev`, where one test switches to the restricted role. No bench test.

## Results

On 1 Jan 2027, on a Windows PC with PostgreSQL 18 and TimescaleDB.

| Check | Result |
|---|---|
| Backend tests on SQLite, in three parts at the same time, and lint | 881 passed, coverage 97 %, `plants.py` covered completely. One of them, the list of all addresses in `test_health.py`, failed first because the new address was missing there; it was corrected and run again |
| The tests of this endpoint, of claims and of the role's rights on PostgreSQL, as `tankai_dev` | 74 passed |
| 13 rules broken on purpose, one at a time | A test failed each time |
| On 2 Jan 2027, with S-209 and S-211 merged in: all backend tests on SQLite, and lint | Passed, coverage 98 % |
| The same day: all tests that use PostgreSQL, as `tankai_dev` | 481 passed, 8 skipped because they need a superuser; CI runs those |

**Not shown:** the restricted role is tried by switching to it inside another login, not with a real login as `tankapi_app`.

## Out of scope

- The dashboard. To use the list, it asks `GET /v1/plants` after the sign-in, turns the numbers into text for its `Plant` type, and takes the tank's device from `device_ids`. Its type allows one device for each tank and needs a case for none.
- Creating or renaming plants and tanks; Terraform; the limit to some plants.

## Open questions `[Confirm]`

1. **`device_ids` is a list** (recommended, taken). A tank may hold several devices unless an admin sets its device limit to one, which a claim respects since S-209. One field would have to hide one of them. If a tank may only ever have one device, the claim must always refuse the second; that is a story of its own.
2. **Each plant carries `customer_id`** (recommended, taken). Our staff see every customer's plants, and two customers may use the same plant name.
3. **No second page** (recommended, taken). 1000 tanks are far more than one customer has. When all customers together pass that, our staff need pages or a choice of customer.

## PR checklist notes

Branch `feature/S-213-tank-list`, title `feat(dashboard): list the caller's plants and tanks (S-213)`, label `story`. No `safety` label. No merge and no auto-merge by the agent.
