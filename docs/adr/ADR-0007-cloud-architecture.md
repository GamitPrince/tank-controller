# ADR-0007: Cloud architecture: hosting, provider, databases, retention, backend and updates

- Status: **Accepted.** Confirmed by the tech lead on 18 Nov 2026 as the direction, including the three proposed rules; approved by prinz-assists, a collaborator other than the author, and merged on 20 Nov 2026 in PR #15. The three gates still hold: no account is opened and nothing is bought until the customers' answers (see Questions for the customers), the early cloud test (see To verify) and a Tiger Cloud quote for 100 and 1,000 devices are in. If a gate fails, we use the fallback in decision 4 or reopen the decision. **Amended on 26 Nov 2026** (S-054), **28 Dec 2026** (S-176)**, 29 Dec 2026** (S-177, S-179)**, 30 Dec 2026** (S-187)**, 31 Dec 2026** (S-194) **and 1 Jan 2027** (S-202) by the tech lead; see Amendments at the end.
- Date: 17 Nov 2026
- Story: P1-00 (issue S-002); shapes P1-12, P1-13, P1-14, P1-16 and the cloud-side stories (to be created)
- Deciders: GamitPrince (project manager / tech lead)
- Depends on: ADR-0004 (communications), ADR-0005 (security), ADR-0006 (ESP32 firmware)
- Phase: Project Phase 1 (read-only monitoring of level and temperature)

## Context

Devices send CBOR records over MQTT over TLS with per-device certificates, outbound only (ADR-0004, 0005). The cloud must receive them, check device identity against our own CA and block list, publish only to each device's own topic (ADR-0005), calculate volume and mass from tank geometry (ADR-0004 decision 10), store the readings, and feed the dashboard. The customers may be large industrial companies (Siemens and Astec Industries were named as the intended customers). The RSD leaves cloud provider and retention open (story cards section 7). Clients need to look back over years to see degradation or a drop in performance.

## Decisions

1. **Hosting model:** managed services from a large cloud provider, not one server that we run ourselves. This means the provider runs the broker, databases, container hosting, backups and patching. The tech lead chose this over the recommended single server in containers. The cost is a monthly bill that grows with devices and data, earlier lock-in to the provider, and learning its tools. Our own code stays in containers and our data in standard formats to limit the lock-in.
2. **Who runs the cloud:** one shared cloud (multi-tenant) in our own account for all customers, not a separate cloud per customer. The data model has a customer, plant, tank, device hierarchy, and every user, query and device is restricted to its own customer. We pay the bill and recharge it to customers. If a customer later requires its own cloud account, the container design keeps that possible but it is extra work.
3. **Provider:** AWS, with AWS IoT Core as the MQTT broker. Our own CA from ADR-0005 is registered with IoT Core, so certificates signed by it are accepted, and devices can register on first connect. Azure (Event Grid MQTT broker) was the close alternative: it also supports X.509 client certificates, per-client topic permissions, QoS 0 and 1, and 1 MB messages. Google Cloud was not chosen: it has no managed MQTT broker since its IoT Core service shut down on 16 Aug 2023. Facts checked on 17 Nov 2026 against AWS and Azure documentation. AWS list prices (US East, from secondary sources verified June 2025, so possibly out of date, and the Mumbai region usually costs more): $1.00 per million messages, metered in 5 KB steps; $0.08 per million connection minutes; $0.15 per million rule triggers plus $0.15 per million actions. Estimated cost for messaging, rules and connection: about $3.40 per device per month at one message per second, about $0.70 if records are batched every 5 s (about $340 or $70 a month for 100 devices; $3,400 or $700 for 1,000). Not priced: Azure, the databases, backend hosting, storage growth, data transfer and the SIM data plan.
4. **Databases:** Tiger Cloud (TigerData, managed TimescaleDB, which is PostgreSQL with time-series features) on AWS in the Mumbai region (ap-south-1), for both the readings and the records (customers, plants, tanks, devices and their claim status, tank geometry tables, users and roles). The tech lead wanted a database built for long-term time series, chosen now so that no migration is needed later. Its documentation describes compression of older data, automatic roll-ups (continuous aggregates) that remain after the detail is dropped, and tiering of old data to cheap object storage that stays queryable with SQL (tiering is a Tiger Cloud feature). It is also sold through the AWS Marketplace (the billing arrangement is to be checked). Chosen over Timestream for InfluxDB 3 plus managed PostgreSQL, which is the recorded fallback: it keeps everything with one vendor and stores data as files in S3, but its roll-up and retention features, price and Mumbai availability are unverified, and it needs a second database for the records. Amazon Timestream for LiveAnalytics is closed to new customers since 20 June 2025. TimescaleDB is not among the extensions listed for Amazon RDS for PostgreSQL (versions 15 to 19), so it comes from the third-party vendor. The cost of this choice is a second vendor, with its own contract, bill and security review, and customer data that sits in the vendor's AWS account. If Siemens or Astec requires a single vendor or data inside our own account, we switch to the fallback.
5. **Retention:** nothing is ever deleted, because clients need years of history to check for degradation. Three layers: (a) every original record is archived in cheap, compressed file storage forever; (b) per-minute summaries (average, minimum, maximum) are kept in the readings database forever; (c) per-second readings are kept in the readings database for 90 days. A deep check on older detail reloads records from the archive first. In Tiger Cloud, the per-minute summaries are continuous aggregates, and the 90-day rule drops per-second chunks only after their aggregates exist and the raw archive holds the originals (a retention rule that is too short can remove the aggregates too). The 90 days and the per-minute step are settings, proposed values [Confirm], and can be changed per customer. Keeping per-second detail in the database forever was not chosen because the cost grows with every device and year (about 2 million values per device per day).
6. **Backend runtime:** the backend runs as containers on a managed container service, fed by a managed queue. IoT Core hands each message to the queue and to the raw archive, so nothing is lost while the backend restarts. The backend decodes the CBOR records, checks them against the signal list, calculates volume and mass, flags stale data, and writes to the database. Serverless functions (AWS Lambda) were not chosen: tied tightly to AWS, harder to test locally, and costs rise with message rate.
7. **Firmware update delivery:** in Phase 1, updates are loaded by a technician on site with a cable, for both the FRDM and the ESP32. Signature checking and rollback work as in ADR-0003, 0005 and 0006. Network updates (OTA) are designed in Phase 2 in their own ADR, with staged release, a stop mechanism, flash space for a second image and a review of the new path. The controller therefore still has no inbound path in Phase 1. The cost is that every fix is a site visit.

Proposed rules (not asked in the decision dialog; to be confirmed by the tech lead with the ADR):

8. **Encryption:** data is encrypted in transit (TLS everywhere) and at rest (the provider's managed encryption for the databases, queue and file storage). [Confirm]
9. **Volume and mass:** calculated in the backend from the tank geometry table (in PostgreSQL) and a temperature-corrected density, with the calculation version stored beside each result, so figures can be reproduced from the raw archive. [Confirm]
10. **Cost control:** a monthly budget and alert is set on the cloud account from the first day, and the cost per device is reviewed at the pilot. [Confirm]

## Consequences

- The data model and every query need customer separation from the start (customer, plant, tank, device). The dashboard needs login and roles per customer (dashboard ADR), and the "claim device" screen of ADR-0005.
- We are tied to AWS earlier than the single-server option would have been. IoT Core and the queue are AWS services. Keeping the backend in containers and the data in PostgreSQL limits this to the broker and the queue.
- Cost grows with devices and data, and our message pricing depends on batching (5 KB metering). Records per message, and how often to send, are therefore also a cost and 4G data decision (open in ADR-0004).
- A second vendor (Tiger Cloud) means a second contract, bill and security review, and the customer data sits in the vendor's AWS account. Large customers may ask for a list of sub-processors or approve only certain vendors, so Siemens and Astec are asked early (see Questions for the customers). If they require one vendor, we switch to the fallback in decision 4.
- Estimated monthly cost for the whole cloud (US East list prices from secondary sources, plus my own estimates, so uncertain): about $130 to $200 for a pilot of 5 devices, $370 to $860 for 100 devices, and $1,900 to $5,300 for 1,000 devices (the all-AWS route is about $230 to $300, $480 to $820 and $1,900 to $5,000). MQTT messaging dominates at fleet size, so how often records are batched matters more than the database. Not included: Tiger Cloud compute prices at 100 and 1,000 devices (not published, estimated), Mumbai uplift, the SIM plans, GST, support plans and people costs.
- The raw archive of every record is a new data store to look after. Reloading old detail from it needs a tool and a procedure (a story).
- Phase 1 fixes need site visits. The pilot site's distance affects this.
- A story card is needed for the cloud (broker setup with our CA and per-device rules, queue, backend, databases, archive, roll-ups), and for cost monitoring. Estimates need review. [Confirm]
- RSD NFR-09 (one gateway for several tanks) is replaced by the customer, plant, tank, device hierarchy, and the RSD wording on FR-COM-01 and FR-COM-05 still needs updating (ADR-0004, 0005).

## To verify (early, in the cloud spike)

- IoT Core registers our own CA, accepts devices that register on first connect, enforces per-device topic rules, and supports cancelling a certificate (the block list of ADR-0005), with exact setup steps.
- IoT Core supports QoS 1, MQTT over TLS on its standard secure port, and MQTT over WebSocket on port 443 (ADR-0004 decision 7).
- IoT Core's rules cannot decode CBOR themselves, so the backend decodes the records. Check how IoT Core passes binary messages to the queue and the archive.
- Prices in the chosen region (Mumbai or Hyderabad), for IoT Core, Tiger Cloud, container hosting, the queue, storage and data transfer, with a calculator run for 10, 100 and 1,000 devices. Check that all the chosen services are available in an India region.
- Tiger Cloud: compute sizes and prices for 100 and 1,000 devices (not published, so a quote is needed); the AWS Marketplace billing arrangement; a private network connection from our backend (no public database endpoint); the security and compliance documents we can show customers; per-minute continuous aggregates kept forever, with tiering, at acceptable cost; point-in-time recovery length (3 days on the Performance plan, 14 on Scale); and an exit test by dump and restore to another PostgreSQL.
- Fallback check, only if needed: Timestream for InfluxDB 3 roll-ups, retention settings, price (about $0.132 per medium node-hour in US East, from a secondary source) and Mumbai availability.
- Reloading raw records from the archive for a deep check works and is fast enough.
- Azure Event Grid pricing and custom-CA setup, if the choice of AWS is ever reopened.

## Not decided here

- Topic layout and the exact message batching (records per message, send rate).
- Backend language and framework, dashboard login and roles, the audit trail (dashboard ADR).
- Infrastructure-as-code tool, monitoring, alerting and backup and restore tests.
- The AWS region and data location. [Confirm: India, for example Mumbai or Hyderabad]
- The pipeline for the cloud code and its tests (CI tooling ADR).
- Network firmware updates (Phase 2 ADR).
- Whether to support a customer's own cloud account later.

## Questions for the customers (Siemens, Astec)

- Which cloud providers and third-party vendors are allowed, and is there an approved-supplier list?
- Must the data stay in India?
- Do they need a list of sub-processors, and what review does each vendor go through?
- Do they accept a shared cloud in our own account, or require their own account or a single vendor?
- Do they have their own industrial platform that the system must feed?

## References

- RSD v0.2: FR-COM-01, FR-COM-03, FR-COM-04, FR-SAF-04, NFR-01, NFR-04, NFR-09, NFR-10
- ADR-0004, ADR-0005, ADR-0006
- AWS IoT Core documentation on own client certificates; Amazon Timestream for LiveAnalytics availability change; Azure Event Grid MQTT broker overview; Amazon RDS for PostgreSQL extension versions

## Amendments (tech lead, 26 Nov 2026, S-054)

The decision record is `docs/stories/S-053-record-26-nov-decisions.md`. Where an amendment and the text above disagree, the amendment wins.

1. **Hosting (decision 1 and "Not decided here"):** long-term target is hybrid hosting. Now: Tank-AI-managed SaaS only, in Tank-AI's AWS account, with strict tenant isolation. Final phase: dedicated deployments in a customer's own AWS account, not current scope. Infrastructure code must support reuse and separate test and production environments. **Gate 1 is not passed:** written Siemens/Astec confirmation of managed hosting, region and data residency, security requirements, integration expectations and any dedicated-hosting need is still outstanding. The internal choice is not customer approval.
2. **Gate 2, the early cloud test:** approved for one test ESP32-S3 + A7672S device, non-production, about 2 to 3 working days: register the device, provision its certificate, connect over MQTT and TLS, publish sample readings, check they arrive, and test disconnect and reconnect. **Free allowances and credits only; no other spending is authorised.** Billing alerts are set and eligibility and limits checked first. Not yet run.
3. **Gate 3, Tiger Cloud:** development and testing use free services or the trial and its credits, if the existing account is eligible. The production target is the Scale plan, subject to sizing of device count, ingestion rate, retention, query load, storage and total cost. No paid subscription or upgrade until that sizing and cost are reviewed. Account eligibility, remaining credits and any outstanding charges are not yet checked. Development data is backed up before a trial ends.
4. **Decisions 6 and 9, mass removed:** the backend calculates level % and volume with the calculation version stored; no density-based mass in Phase 1 (ADR-0004 amendment 1).

## Amendments (tech lead, 28 Dec 2026, S-176)

These replace the status of the three gates in the amendments of 26 Nov 2026. The rules of those amendments still apply.

1. **Gate 1, the customers' answer: passed.** The customers' reply has arrived, and they agree to the proposed setup: Tank-AI-managed hosting in Tank-AI's own AWS account. The reply itself is confidential and is not kept in this repository. [Confirm] by the tech lead from the reply: region and data residency (India), security requirements, integration expectations, and Tiger Cloud as a second vendor, which holds customer data in its own AWS account.
2. **Gate 2, the early cloud test: partly run.** An ESP32-S3 connected to AWS IoT Core with its own certificate and published on the bench, on the tech lead's free trial account (S-147, S-156). The ESP32 has since been dropped from Phase 1 (S-161), so the test has to be run with the FRDM, on free allowances and credits only. That is S-177, which records the result.
3. **Gate 3, Tiger Cloud: open.** The account exists, and its setup is still to be done. Remaining credits, sizing and total cost are not yet reviewed, so there is still no paid plan.

Until gates 2 and 3 are passed too, nothing is paid for and no production resource is created.

## Amendments (tech lead, 29 Dec 2026, S-177)

This replaces the status of gate 2 in the amendments of 28 Dec 2026.

1. **Gate 2, the early cloud test: passed.** The FRDM took the place of the ESP32-S3 as the test device, under the same limits: free allowances and credits only. It connected to AWS IoT Core with its own key and certificate, and its records arrived and decoded. An unplugged cable, a deactivated certificate and a reset lost none. AWS refused wrong certificates, a wrong topic and a wrong client ID. The estimated cost was 0.03 US dollars, covered by credits. The results are in `docs/stories/S-177-frdm-iot-core.md`.
2. **Region of the test:** Sydney (`ap-southeast-2`), for the test only. The production region is still to be confirmed; India stays the proposal.
3. **Not tested, still to verify:** registering our own CA, devices that register at their first connection, the production policy, and MQTT over WebSocket on port 443.

Gate 3 is still open. Until it is passed, nothing is paid for and no production resource is created.

## Amendments (tech lead, 29 Dec 2026, S-179)

The measured result for gate 3, Tiger Cloud. All figures and their sources are in `docs/stories/S-179-tiger-cloud.md`. **The gate is still open: its status is the tech lead's decision.**

1. **Region:** the tech lead confirmed that the data may be kept in any region, so there is no residency limit. Mumbai (`ap-south-1`) stays the choice; Tiger Cloud offers it. The backend must run in the same region as the database: over a long distance nearly all of the time is spent on the way.
2. **What was tested:** the 30-day trial was over, so the free service in North Virginia was used, with simulator data. All migrations, policies, triggers and rights work there without a change, with PostgreSQL 18.7 and TimescaleDB 2.32.3. Speed in Mumbai was not tested.
3. **Size:** 0.63 GB per device and day with today's tables, because each reading is stored twice and nothing is compressed. One compressed table in place of the two would need about 2 MB a day for the readings (simulator data).
4. **Cost of the database at 100 devices after one year, calculated:** 1,668 to 6,926 US dollars a month with today's tables, and 456 to 866 with one compressed table. The range is this wide because the storage rate is not clear before a quote. The estimate in Consequences for the whole cloud (370 to 860) is therefore too low.
5. **Speed:** without an index on the scan time, storing one message takes over 3 seconds once a device has 90 days of scans. With it, 0.09 seconds.
6. **Before any paid plan:** the index, readings stored once in a compressed table, and a written quote for Scale in Mumbai.

## Amendments (tech lead, 30 Dec 2026, S-187)

The database measured again after readings are stored once and compressed (S-181 to S-186). This replaces points 3 to 5 of the amendment of S-179; its point 6 is done except for the quote. All figures and their method are in `docs/stories/S-187-measure-again.md`. **Gate 3 is still open: its status is the tech lead's decision.**

1. **Size:** 38 MB per device and day instead of 630 MB, with simulator data. The readings need 2.7 bytes each, 5.4 MB a day.
2. **Cost of the database on Scale, calculated:** 431 to 744 US dollars a month for 100 devices after one year, 462 to 900 after five. For 1,000 devices 2,195 to 5,321 and 2,506 to 6,878, for 5 devices 40 to 63. The low and the high figure stay until the quote says how storage is counted. The computing power, 353 of the 431 at 100 devices, is assumed from prices for North Virginia.
3. **The estimate in Consequences** for the whole cloud at 100 devices (370 to 860) stays too low, because the database alone needs most of it.
4. **Speed with 90 days of one device:** storing one message 59 ms, `/latest` 34 ms.
5. **Retention (decision 5) is kept as written.** A trim of our own drops readings after 90 days only once the raw archive holds them, and never a minute. The other record of a scan (its time and archive key) is kept 30 days. The trim must run on a schedule from the first month on.
6. **To solve before a large plant is connected:** the daily limit check counts all of the plant's scans of the day for every message. With 20 devices in a plant one message takes about 0.7 s late in the day.
7. **Not shown:** real plant data, Tiger Cloud with the new tables, and the speed in Mumbai.

## Amendments (tech lead, 31 Dec 2026, S-194)

Decided with S-191 and written as Terraform files in S-194. Nothing is deployed, and gate 3 is still open.

1. **Only the backend writes the raw archive (decision 6).** IoT Core hands each message to the queue only, no longer to the archive as well. The backend archives the original bytes before it stores the scans, and deletes the message from the queue only after both. Nothing is lost while the backend restarts, because the message waits in the queue, up to 7 days. Two reasons: a reading may be dropped from the database only when the key of its archived message is known (S-186), and a second copy would double the archive's write requests, the largest cost of the data path.
2. **The raw archive is write-once (decision 5):** S3 Object Lock in governance mode, 10 years, and no expiry after that. No role of ours can delete from it. The owner of the account can, for example when a customer leaves.

## Amendments (tech lead, 1 Jan 2027, S-202)

Decided by the tech lead on 31 Dec 2026 with the plan in `docs/stories/S-196-backend-on-aws.md`, and written as Terraform files in S-196 to S-202 and S-205. Nothing is deployed, and gate 3 is still open.

1. **The managed container service (decision 6) is Amazon ECS with Fargate.** AWS runs the containers, and there is no server of ours to look after. One image serves five parts: the web API, the queue consumer, the daily audit copy, the daily trim, and the database step, which only a person starts. The image is named by its checksum. **One consumer for now,** enough for about 15 devices (calculated): with several, alarms can be lost.
2. **The login to the database.** The address and the passwords are in two safes in AWS Secrets Manager, one for the backend's own login and one for the owner of the tables. The tech lead types them in; Terraform never knows a value. AWS hands them to a container when it starts. Only the trim and the database step get the owner's login. The connection is encrypted, and the server's certificate is checked.
3. **One exception to "TLS everywhere" (decision 8):** between the private load balancer and the web API the connection is not encrypted. It stays inside our own network, which accepts nothing from the internet. Every other connection is encrypted. How the browser's connection is encrypted is part of the dashboard's hosting.
4. **Cost, calculated** in US dollars a month for Mumbai, without tax: these parts about 45 in test when always on, about 1 when switched off, about 60 in live with 5 devices and about 195 with 100. **The whole cloud in live:** about 120 to 145 with 5 devices and about 1,060 to 1,370 with 100, of which the database is 431 to 744 until the quote (S-187). This replaces the estimates for 5 and 100 devices in Consequences (130 to 200, and 370 to 860).
