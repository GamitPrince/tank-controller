# S-216: The API returns a tank's alarm thresholds and level configuration

- **Story ID:** S-216 (issue #455). Points: 1
- **Status:** built on 2 Jan 2027
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `infrastructure/` and `.github/` are not changed

## Goal

The dashboard can show a tank's settings, and edit them starting from what is in force. Until now the API could only set them (S-102, S-103).

## Phase check

Phase 1, read-only. Two `GET`s; nothing is written except the audit entry for our own staff, and nothing is sent to a device. Nothing is deployed.

## Decisions already made

- **ADR-0008 decision 3:** the backend checks every request.
- **S-078:** another customer's tank answers 404 exactly as an unknown one does.
- **S-080:** every request of our own staff is recorded.
- **S-086, S-089:** a row holds over `[valid_from, valid_to)` on the server's clock.

## The endpoints

`GET /v1/tanks/{tank_id}/alarm-thresholds`

```json
{"thresholds": [{"id": 2, "valid_from": 1763683100, "measure": "signal", "signal_id": 1001,
  "direction": "high", "alarm_class": "warning", "limit": 18000, "deadband": 200}]}
```

`GET /v1/tanks/{tank_id}/level-configuration`

```json
{"configuration": {"id": 2, "version": 2, "valid_from": 1763683100, "calculation_version": 1,
  "range_low_mm": 0.0, "range_high_mm": 2000.0, "max_height_mm": 2000.0,
  "points": [{"height_mm": 0.0, "volume_l": 0.0}, {"height_mm": 2000.0, "volume_l": 3500.0}]}}
```

- The fields are those of the `PUT` bodies, so a client can send one back after removing `id`, `valid_from` and `version`.
- Only what is in force at the server's second; no history (`config-changes` has that).
- A configuration stored before the span rule (S-107) is returned as it stands.

## `[Confirm]`

1. **Who may read:** operator, maintenance and admin of the tank's customer, and `service` for any tank. This follows S-101 ("operator and maintenance keep read access").
2. **Nothing configured:** 200 with `{"thresholds": []}` or `{"configuration": null}`. 404 stays for a tank that is unknown or another customer's.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/threshold_edit.py`, `level_config_edit.py` | The two `GET` routes |
| `backend/tankapi/settings_edit.py` | `require_viewer` |
| `backend/tankapi/thresholds.py`, `level_config.py` | Also carry the row's ID and start, which do not count in comparisons |
| `backend/tests/test_settings_read.py` (new), `test_backend_role.py`, `test_health.py` | The rules below |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None in `interfaces/`. No migration, no new database right and no new setting. `level.py` and `tank_level.py` are unchanged.

## Acceptance criteria

1. Each role of a customer reads its own tank's settings in force; closed and future rows are not shown.
2. Nothing configured, another customer's tank, an unknown tank and a missing token are answered as above.
3. `service` reads any tank and the request is recorded.
4. Both endpoints work as the restricted database role. Coverage at least 80 %.

## Test plan

pytest on SQLite, and on PostgreSQL where `TANKAPI_TEST_DATABASE_URL` is set. No bench test.

## Out of scope

The dashboard, past settings, and any change to how settings are written or levels calculated.

## PR checklist notes

Branch `feature/S-216-read-settings`, title `feat(dashboard): return a tank's thresholds and level configuration (S-216)`, label `story`. No `safety` label. No merge and no auto-merge by the agent.
