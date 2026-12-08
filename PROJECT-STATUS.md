# Tank-AI Phase 1 Project Status

**Last updated:** 2026-12-08 (S-139 merged, #293).
**Status:** Phase 1 code built and tested locally, story by story; no real AWS account exists; the EE's hardware delivery and ADR-0007's three cloud gates are still outstanding. This file is a summary — the per-story detail and the current status of each lives in [`docs/stories/README.md`](docs/stories/README.md), which is the source of truth when the two disagree. The team's standing rules and the full picture of what is and is not done are in [`AGENTS.md`](AGENTS.md) section 10; that section is current as of this story (S-139/S-140) even though its own "Last updated" line has not been re-stamped.

---

## 1. Folder-by-folder, local state only

| Folder | State |
|---|---|
| `firmware/` | Every Phase 1 plant signal is read on `native_sim` (level switches, alarm/trip contacts, PT100s, equipment status, radar/pressure 4-20 mA), with the flash log, CBOR encoding, framed UART link and uplink thread all built and host-tested. No board overlay beyond `native_sim`, no real SPI/GPIO reads, no clock-sync wiring on real hardware, no watchdog wired to a real silicon watchdog — all of that waits on the EE's pin mapping (ADR-0002, unwritten). |
| `esp32/` | The link library and batch-publisher logic are host-tested with Unity. The ESP-IDF glue (Wi-Fi/4G failover, MQTT TLS client, device provisioning) is written and host-tested, but never run against real hardware, a real broker, or a real network. No FRDM-to-ESP32 end-to-end test on real boards yet. |
| `backend/` | FastAPI app, CBOR decode, ingest, readings, ownership, auth, audit, level/alarm/threshold logic, per-minute aggregates, config change log, raw archive and retention all built and pytest-tested, SQLite in CI and an opt-in local PostgreSQL + TimescaleDB for the rest. **No AWS account, no deployed database, no real queue, no real S3 bucket.** The Cognito token check, IoT Core consumer, Docker image build and Terraform blueprints are all code that has been written and tested locally or with mocks — none of it has been applied against a real AWS account. |
| `simulator/` | Produces every Phase 1 signal, with fault injection, outage replay and batch messages; tested on the host. |
| `dashboard/` | TypeScript/React SPA with a mock API client and, since S-137/S-138, a real HTTP client wired to the local backend (`VITE_API_MODE=http`). Runs on a developer machine against the local backend only. **Not deployed anywhere** — no AWS storage, no CDN, no public URL. |
| `hardware/` | Bill of materials and wiring notes only. Pin mapping, the board overlay, real SPI/GPIO reads and the hardware test records are the EE's and are not in this repo. |
| `interfaces/` | CBOR schema and versioned signal list, current with the backend and dashboard. |
| `docs/` | ADR-0003 to 0009 merged and amended; ADR-0001 still Proposed; ADR-0002 (hardware) unwritten, waiting on the EE. Every Phase 1 story has a spec in `docs/stories/`, whose README table is the authoritative per-story status. |
| `infrastructure/` | Terraform blueprints and a Cognito pre-token Lambda source exist as code, written and reviewed, **never applied**. No Terraform state, no AWS account, no deployed resource of any kind. |
| `scripts/` & `.github/` | CI jobs for firmware, simulator, backend, esp32 and dashboard, each with an 80% coverage gate. |

---

## 2. What is genuinely blocking a real deployment

Unchanged from AGENTS.md section 10:

1. **No AWS account has been opened.** ADR-0007's three gates must pass first and have not: written Siemens/Astec hosting confirmation, the free-tier-only IoT Core proof of concept (not yet run), and a Tiger Cloud eligibility/sizing check. Agents never open cloud accounts.
2. **The EE's hardware delivery.** ADR-0002 (hardware) is unwritten; the pin mapping is what unblocks the FRDM board overlay, real SPI/GPIO reads, and the private hardware test records.
3. **A Postgres service in GitHub CI** — the Postgres-marked backend tests run only on a developer's own machine today; CI itself still runs on SQLite.
4. **The backend's own deployment login**, separate from the already-granted `tankapi_backend` application role.

Until the AWS gates clear, every cloud-shaped story (Cognito, IoT Core, SQS, Docker, Terraform, S3 audit copy) stays code and local tests only, whatever its README row's wording might otherwise suggest.

---

## 3. Order of work

There is no standing approved order beyond the story in hand (AGENTS.md section 10). Each next story is chosen one at a time by the tech lead. Do not infer a roadmap or a completion percentage from this file; read `docs/stories/README.md` for what has actually merged.

---

**For the full, current picture — what is done, what is not, what is blocked on people rather than code, and what must never be done by an agent (opening a cloud account, editing CODEOWNERS, pushing to `develop`/`main`) — read [`AGENTS.md`](AGENTS.md) in full.** This file exists only as a shorter folder-level summary and must be kept consistent with it.
