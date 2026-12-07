# Tank-AI — Phase 1 Story Cards (Draft for Review)

# Tank-AI — Phase 1 Story Cards

Oct 26, 2026 · @prince

## 1. Scope and How to Read This

Phase 1 breaks into 27 stories worth 107 story points, planned over four 2-week sprints. Phase 1 is read-only monitoring of level and temperature only: no control, no AI, and nothing wired into the hardwired safety chain.

The stories come from the Phase 1 requirements in RSD v0.2 (every requirement marked Phase 1). Anything marked Phase 2 or later, including sensor mismatch checks, time-to-high-level and stratification flags, is not in this backlog.

**ID convention.** Stories use temporary IDs P1-00 to P1-26 so they do not clash with existing GitHub numbers. When the issues are created, each gets its real story ID (for example S-0xx) and the branch `type/S-0xx-short-description`. [Confirm]

**Workflow rules applied to every story** (SOP-SDLC-001 and the GitHub Workflow Guide):

- No story card, no work. Branch and pull request only; never push to `main` or `develop`.
- At least one reviewer who is not the author; CI must be green; squash merge; pull requests under about 300 changed lines.
- Definition of Done: acceptance criteria met, tested on simulator or bench, unit tests at or above 80% coverage, no open Critical or High bugs, docs and CHANGELOG updated.
- A story touching a safety function needs the Electrical Engineer’s approval and a recorded test result. A story touching `interfaces/` needs review from all three developers.

Story points are Fibonacci estimates proposed by me and need the team’s confirmation.

## 2. Epics Overview

Six epics cover Phase 1. Field sensing and gateway work carry the most points because every later screen depends on them.

| Epic | Stories | Count | Points | Main components | RSD references |
| --- | --- | --- | --- | --- | --- |
| E1 Foundation | P1-00 to P1-03 | 4 | 16 | docs, simulator, interfaces | Playbook workflow and ADRs; register map for FR-COM-01 |
| E2 Field sensing | P1-04 to P1-10 | 7 | 23 | firmware | FR-LVL-01, 02; FR-TMP-01 to 03; FR-SAF-01, 02, 05 |
| E3 Gateway and telemetry | P1-11 to P1-16 | 6 | 23 | gateway | FR-COM-01, 03, 04, 05 |
| E4 Cloud, alarms and access | P1-17 to P1-20 | 4 | 18 | dashboard (backend) | FR-SAF-03, 04; FR-HMI-06; NFR-05 |
| E5 Dashboard | P1-21 to P1-23, P1-26 | 4 | 19 | dashboard | FR-HMI-01, 05, 07; NFR-08 |
| E6 Documentation and release | P1-24 to P1-25 | 2 | 8 | docs, simulator | Playbook documentation and release rules |
| **Total** |  | **27** | **107** |  |  |

## 3. Story Backlog

Review flags: EE = Electrical Engineer must approve (safety function); ALL3 = all three developers review (tech-stack ADRs and `interfaces/`); REG = adds registers to the register map, so it follows P1-03.

| ID | Epic | Story | Component | RSD | Pts | Priority | Review flag |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1-00 | E1 | Choose the tech stack and record each decision as an ADR: controller and gateway hardware, firmware, gateway, cloud, dashboard and CI tooling | docs | Playbook; NFR-05, NFR-09 | 5 | M | ALL3; EE on hardware |
| P1-01 | E1 | Set up repository structure, branch protection, pull request template and CI skeleton | docs | Playbook | 3 | M |  |
| P1-02 | E1 | Build a simulator for level, temperature, switch-status and trip-status signals, with fault injection | simulator | FR-LVL-01, FR-TMP-01 | 5 | M |  |
| P1-03 | E1 | Define register map v1 for Phase 1 signals: level, temperatures, switch and trip status, device health | interfaces | FR-COM-01 | 3 | M | ALL3 |
| P1-04 | E2 | Read radar level; compute level %, volume and mass from the geometry table with temperature-corrected density | firmware | FR-LVL-01 | 5 | M | REG |
| P1-05 | E2 | Read high-high and low-low level switches as status-only inputs | firmware | FR-LVL-02, FR-SAF-01, 02 | 3 | M | EE |
| P1-06 | E2 | Read multi-zone PT100 product temperatures | firmware | FR-TMP-01 | 5 | M | REG |
| P1-07 | E2 | Read heater sheath, heater pocket and thermal-oil inlet/outlet temperatures, read-only | firmware | FR-TMP-02 | 3 | M | REG |
| P1-08 | E2 | Read ambient temperature and wind input | firmware | FR-TMP-03 | 2 | S | REG |
| P1-09 | E2 | Read over-temperature, emergency-stop and pump dry-run trip status, and fire or gas status where fitted, as status-only inputs | firmware | FR-SAF-02, 05 | 3 | M | EE |
| P1-10 | E2 | Prove and document that no output or write path reaches the hardwired safety chain | firmware, hardware | FR-SAF-01 | 2 | M | EE |
| P1-11 | E3 | Poll field devices over 4-20 mA, Modbus RTU and Modbus TCP | gateway | FR-COM-01 | 5 | M |  |
| P1-12 | E3 | Publish readings over MQTT | gateway | FR-COM-01 | 3 | M |  |
| P1-13 | E3 | Expose readings over OPC UA | gateway | FR-COM-01 | 5 | M |  |
| P1-14 | E3 | Buffer data locally during a link outage and forward it with original timestamps | gateway | FR-COM-03 | 5 | M |  |
| P1-15 | E3 | Synchronise device clocks so trends line up | gateway, firmware | FR-COM-04 | 2 | M |  |
| P1-16 | E3 | Enforce VPN-only remote access with no open inbound ports | gateway | FR-COM-05, NFR-05 | 3 | M |  |
| P1-17 | E4 | Ingest and store telemetry in cloud time-series storage with a defined retention period | dashboard (backend) | Section 1.1 | 5 | M |  |
| P1-18 | E4 | Threshold alarms in Critical, Warning and Advisory classes, with acknowledgement and audit trail (no analytics) | dashboard (backend) | FR-SAF-03 | 5 | M |  |
| P1-19 | E4 | Show a stale-data flag when the gateway or cloud link drops | dashboard (backend) | FR-SAF-04 | 3 | M |  |
| P1-20 | E4 | Role-based login (operator, maintenance, admin, service) with audit trail for configuration changes | dashboard (backend) | FR-HMI-06, NFR-05 | 5 | M |  |
| P1-21 | E5 | Main tank screen: tank graphic, level, volume, temperature, heater, pump and valve status, alarm banner, dispatch readiness | dashboard | FR-HMI-01 | 8 | M |  |
| P1-22 | E5 | Apply the colour code (green, amber, red, grey), with text as well as colour on alarms | dashboard | FR-HMI-05, NFR-08 | 3 | M |  |
| P1-23 | E5 | Trend charts with CSV export and PDF reports | dashboard | FR-HMI-07 | 5 | S |  |
| P1-24 | E6 | Write README, setup guide, runbook, CHANGELOG and Feature Completion documents | docs | Playbook | 3 | M |  |
| P1-25 | E6 | Run the bench factory acceptance test with the simulator and tag `sys-v0.1.0` | simulator, docs | Playbook | 5 | M |  |
| P1-26 | E5 | Design the dashboard screens in Figma: main tank screen, trend view, login and alarm banner, with the colour code and a tablet layout for use with gloves | dashboard | FR-HMI-01, 05; NFR-08 | 3 | M |  |

## 4. Acceptance Criteria

Each story is tested on the simulator or bench. Values marked [Confirm] come from RSD proposals that are still open.

| ID | Acceptance criteria |
| --- | --- |
| P1-00 | One ADR per layer (controller and gateway hardware, firmware, gateway, cloud, dashboard, CI tooling) is in docs/adr/ with the options considered, the decision and the reasons; all three developers review each ADR and the Electrical Engineer reviews the hardware ADR; every chosen tool is free or has a recorded cost approval; a minimal skeleton in each layer builds in CI |
| P1-01 | Folders for firmware, gateway, dashboard, simulator, hardware, interfaces and docs exist; direct pushes to `main` and `develop` are blocked; a pull request with failing CI or no reviewer cannot merge; the pull request template carries the playbook checklist |
| P1-02 | Simulator produces every Phase 1 signal over the same interfaces as real devices; it can inject a sensor fault, an out-of-range value and a link drop; it starts from one command with no hardware |
| P1-03 | Every Phase 1 signal has address, type, unit, scale, update rate and a read-only flag; the map carries a version number; all three developers have approved it |
| P1-04 | Level %, volume and mass match the geometry table within 0.5%; density is corrected for temperature; a failed radar shows a fault state, never a stale value; unit test coverage at or above 80% |
| P1-05 | High-high and low-low states reach the dashboard within 5 s; the inputs are read-only; Electrical Engineer approval and test result are recorded |
| P1-06 | Every configured zone (bottom, mid, upper, heater zone, outlet, return) is read and logged; a broken or shorted RTD is flagged within 60 s and excluded from displayed values; accuracy meets the target in NFR-02 [Confirm] |
| P1-07 | Sheath, pocket and thermal-oil values are read-only with no write registers; out-of-range values are flagged |
| P1-08 | Ambient temperature is shown; wind is shown where fitted; a missing sensor causes no error |
| P1-09 | Each trip state is shown within 5 s; fire or gas status appears only where fitted; Electrical Engineer approval and test result are recorded |
| P1-10 | Schematic and firmware review show no output, relay or coil connected to the safety chain; a simulated trip changes nothing in the safety chain from software; the Electrical Engineer signs the written record |
| P1-11 | Each device is read on schedule (level and temperature every 1 s per NFR-01); a silent device is flagged within 60 s; tested against the simulator |
| P1-12 | Each message carries value, unit, quality flag and timestamp; the client reconnects automatically after a broker restart |
| P1-13 | An OPC UA client can browse and read all Phase 1 signals and the values match the MQTT values [Confirm that OPC UA is needed in Phase 1] |
| P1-14 | A 24-hour link outage loses no data after reconnect; forwarded data keeps its original timestamps; behaviour when the buffer is full is defined and logged [Confirm buffer length] |
| P1-15 | All device clocks agree within the agreed limit [Confirm limit, for example 1 s]; the time source is documented; a clock error above the limit raises a Warning |
| P1-16 | An outside port scan finds no open inbound ports on field devices; remote access works only through the VPN; every session is logged |
| P1-17 | Telemetry is stored with original timestamps and can be queried by signal and time range; the retention period is configured [Confirm]; buffered data forwarded after an outage creates no duplicates |
| P1-18 | Each alarm records class, time, acknowledgement and who acknowledged it; alarm history cannot be edited; thresholds are configurable; no alarm writes to any device |
| P1-19 | Unplugging the gateway shows the stale-data flag within 30 s; stale values are labelled as stale; the flag clears when data returns |
| P1-20 | Four roles exist with distinct permissions; a restricted action is blocked for a lower role; each configuration change is logged with user and time; passwords are stored hashed |
| P1-21 | Every listed item is present; values are less than 5 s old when the link is up; active alarms show in the banner; controls are large enough to use on a tablet with gloves |
| P1-22 | Colours match the code; every alarm shows a text label as well as colour; no blue AI-recommendation element appears in Phase 1 |
| P1-23 | Any signal can be trended over a chosen period; CSV export matches stored values; a PDF report is produced for a chosen tank and period |
| P1-24 | All listed documents exist; a developer who did not write the setup guide can bring up the simulator system by following it; completed features are indexed in the Feature Registry |
| P1-25 | Acceptance criteria of all Must stories are shown on the bench; no open Critical or High bugs; CHANGELOG updated; release pull request raised into `main`; the `sys-` tag is recorded |
| P1-26 | Designs exist for the main tank screen, trend view, login and alarm banner and are linked from docs; the colour code (green, amber, red, grey) and text labels on alarms are shown; controls are sized for tablet use with gloves; the dashboard developer and an operator representative have reviewed them [Confirm reviewers] |

## 5. Proposed Sprint Plan

Four 2-week sprints at about 26 points each finish Phase 1 in eight weeks, if the team’s real velocity is close to that. [Confirm velocity and team size]

| Sprint | Goal | Stories | Points |
| --- | --- | --- | --- |
| 1 | Tech stack decided; repository, simulator and register map ready; level and temperature reads start | P1-00, 01, 02, 03, 04, 06 | 26 |
| 2 | Remaining sensor reads and safety-status inputs done and proven read-only; gateway polls devices and buffers data; data flows over MQTT | P1-05, 07, 08, 09, 10, 11, 12, 14 | 26 |
| 3 | Cloud storage, alarms, stale-data flag, login, time sync, VPN and dashboard screen designs | P1-15, 16, 17, 18, 19, 20, 26 | 26 |
| 4 | OPC UA, dashboard, documents and bench acceptance test | P1-13, 21, 22, 23, 24, 25 | 29 |

Order inside a sprint matters: P1-00 comes first, so the stack is chosen before any code is written; P1-03 comes before every story marked REG, P1-12 before P1-17, and P1-17 before the alarm, login and dashboard stories. The screen designs in P1-26 are finished in sprint 3, so the dashboard developer can start the P1-21 layout against simulator data in sprint 3, but the story closes in sprint 4. Sprint 4 is the heaviest at 29 points; P1-23 is a Should story and can slip if needed.

## 6. Safety and Interface Review Flags

Eight stories carry a mandatory extra review. Any defect found in a safety function is rated Critical and stops the release.

| Stories | Flag | Required before merge |
| --- | --- | --- |
| P1-05, P1-09 | Safety function: reads trip and switch status | Electrical Engineer approves the pull request; test result recorded; inputs confirmed status-only |
| P1-10 | Safety function: proof of no write path | Electrical Engineer signs the written record after a schematic and firmware review |
| P1-03 | Changes `interfaces/` | All three developers review and approve the register map |
| P1-04, P1-06, P1-07, P1-08 | Add registers to `interfaces/` | Register additions reviewed by all three developers, using the version set in P1-03 |

Changes under `firmware/src/safety/` need the Electrical Engineer’s approval whichever story makes them.

## 7. Items to Confirm Before Creating GitHub Issues

The backlog was approved on 26 October 2026. None of these items block it, but each changes a story if the answer differs from my assumption, so each is settled when the story concerned starts.

| # | Question | My assumption |
| --- | --- | --- |
| 1 | Do the temporary IDs P1-00 to P1-25 become new S-numbers, or do existing S-numbers already cover some of these? | New numbers from the next free S-number |
| 2 | Which repository component holds the cloud backend: dashboard, or a new folder? | Under `dashboard` |
| 3 | Does the volume and mass calculation (P1-04) run in firmware or in the gateway? | Firmware |
| 4 | Is OPC UA needed in Phase 1 (P1-13), or can it move to Phase 2? RSD FR-COM-01 lists it as Must. | Phase 1, as in the RSD |
| 5 | With no AI in Phase 1, what does “dispatch readiness” on the main screen (P1-21) show? | A simple status: product temperature inside a set band |
| 6 | Is Phase 1 built on the first hardware revision, since the playbook brings the Rev B board in Phase 2? Which sensors are available for bench testing? | First revision; simulator used where sensors are missing |
| 7 | Which cloud provider, and what retention period for stored data? | Free-first tooling; retention set in P1-17 |
| 8 | Should the secondary pressure level reading be displayed in Phase 1, even though the mismatch check is Phase 2? | Displayed as a raw value only, no comparison |
| 9 | Are alarm notifications (SMS or email) wanted? They are not in the RSD, so no story exists. | Not needed in Phase 1 |
| 10 | Are the story points and the 26-point sprint velocity realistic for the team? | Proposals only |
| 11 | Does the team have preferences or limits for the tech stack (board, language, hosting, existing skills)? Options per layer are proposed in P1-00. | Free-first options proposed per layer; the team chooses |