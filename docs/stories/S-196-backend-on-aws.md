# S-196: The backend on AWS, as code

- **Story ID:** S-196 (issue #417). Points: 1 for this story, about 13 with the five that follow.
- **Status:** approved by the tech lead on 31 Dec 2026, with all recommendations below. Steps 1 to 5 are built (S-196 to S-201), and the containers of step 6 (S-202); its services and daily jobs follow in S-205. Nothing is applied
- **Component:** `infrastructure/` and backend (`backend/`). Title scope `dashboard`, as in S-191 to S-194
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` is not changed. `.github/` only in step 2, one workflow, named below.

## Goal

The Terraform files and the backend's code describe everything the backend needs to run on AWS: its containers, the user login, the database login and a budget alert.

This is code only, checked on the development PC and in CI. Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. The backend receives records and serves them to people. No part of this can send anything to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0007:** containers on a managed service, fed by the queue. Mumbai (`ap-south-1`). Encrypted in transit and at rest. A monthly budget with an alert from the first day. Tiger Cloud as the database. **Gate 3 is open, so nothing is deployed.**
- **ADR-0008:** login with Amazon Cognito, Essentials. Four roles. A user belongs to one customer. A daily write-once copy of the audit trail. The API behind the same address as the dashboard.
- **ADR-0009:** Terraform, separate test and live. Images on GitHub Container Registry. The test copy is small or switched off when idle.
- **S-179:** the backend logs in to the database as `tankapi_app`; migrations and the trim run as the owner of the tables.
- **S-186:** the trim has to run on a schedule. **S-191:** test and live get an AWS account each.

## What was found

Read in the code, tried on the PC, or read in AWS's documentation on 31 Dec 2026.

**The leads that were to be checked**

| Question | Answer |
|---|---|
| Is everything in the image? | **No.** The PostgreSQL driver is there since S-191. The migrations, `alembic.ini` and the SQL files are not, so the image cannot prepare a database |
| The audit copy with two web containers? | Both write the same day's file. Harmless, but double |
| **With none running at 02:00?** | **That day is never copied.** Nothing notices or catches up. An error is only logged, too |
| Can the container service fetch our image? | **Yes, without a credential.** The image is already public (tried without a login). It needs a way to the internet |
| Is 10 messages a second right for one consumer? | **Only for a whole processor.** See "How much one consumer can do" |
| How does a user get a customer and a role? | The customer is a field of the user, `custom:customer_id`, which the trigger copies into the token. The role is the group. The trigger needs the **Essentials** plan, which ADR-0008 already chose; free up to 10,000 users a month |
| Server-sent events? | The backend has none; the dashboard asks every few seconds. The load balancer cuts a silent connection after 60 s by default, CloudFront after 30 s. Both can be set higher. A later story must send a sign of life in between |
| Is everything offered in Mumbai? | Yes: ECS with Fargate, load balancer, Cognito, Lambda, Secrets Manager, logs, the scheduler, and CloudFront's private way to a load balancer. AWS App Runner takes no new customers any more, so it is out |

**Further faults that would have shown up on the first day**

| Finding | Effect | Where it is solved |
|---|---|---|
| **S-113's command for the app client does not say which fields a user may change.** By AWS's reference, all of them are then allowed, `custom:customer_id` too | **Users could move themselves to another customer and read its data** | Step 4 |
| **With several consumers, alarms can be lost.** A scan older than one already judged is stored but not judged. Several consumers handle a device's waiting messages out of order. Two at once can also record the same alarm twice (read in the code, not tried) | A short alarm during an outage may be missing from the alarm history. The readings are all stored | One consumer for now, decision 3 |
| The web app opens up to 15 database connections per container; `tankapi_app` may have 20 | Two containers can use up the limit | Step 3 |
| The web app does not replace a connection that the database closed, and an error can write plant data into the log. The consumer had both corrected in S-191 | Failed requests after a database restart | Step 3 |
| A stop signal does not reach the consumer, because it is the container's first process | It is killed after 30 s in the middle of its work. Its messages come back 5 minutes later; nothing is lost | Step 3 |
| The one role for the backend lets the web app read the queue and write the archive | More rights than needed | Step 5 |
| **`tankapi_app` may not store a device claim or a plant's limits.** `claim.py` and `limits_edit.py` write to tables that the grants open for reading only | Claiming a device fails in the cloud. The tests run as the owner and do not see it | **Not here:** a bug of its own, needed before the first customer |
| Nothing in the code creates a customer, a plant or a tank | They have to be added to the database by hand | **Not here,** needed before the first customer |

## Design

### 1. The containers

**Amazon ECS with Fargate:** AWS runs the containers, and there is no server of ours to look after. All parts use the same image with another start command.

| Part | Start command | Runs | Size | Database login | Rights in AWS |
|---|---|---|---|---|---|
| Web API | `uvicorn tankapi.main:app` | 1 in test, 2 in live | 0.25 processor, 0.5 GB | `tankapi_app` | None |
| Consumer | `python -m tankapi.consumer` | 1 | the same | `tankapi_app` | Receive and delete in the ingest queue, add to the raw archive |
| Audit copy | `python -m tankapi.audit_copy` | Daily, 02:00 UTC | the same | `tankapi_app` | Add to the audit bucket |
| Trim | `python -m tankapi.trim` | Daily, 03:00 UTC | the same | owner | None |
| Database step | `python -m tankapi.migrate` | Only when a person starts it | the same | owner, and the password of `tankapi_app` | None |

- **Memory:** 119 MB for the consumer and 136 MB with everything loaded (measured). 0.5 GB is the smallest size and enough.
- **The image is named by its checksum,** not by its tag. So nobody can change what runs by moving a tag.
- **The daily jobs** are started by Amazon EventBridge Scheduler. It repeats a failed start, not a failed job; both jobs make up for a missed day the next time. **The audit copy copies the last 7 days** each time instead of only yesterday: the same content again, a few small files, and no new right.
- **The containers** do not run as root and cannot be entered from outside.

**Network**

- **Private load balancer.** It has no public address, so nobody on the internet reaches the API. The next story, the dashboard's hosting, puts CloudFront in front of it, with dashboard and API under one address (ADR-0008 decision 8). Until then only the load balancer's own check calls `/health`.
- **The containers get a public address but accept no connection from outside;** the web API accepts the load balancer only. They need the way out for the image, the queue, the login keys and the logs. The usual alternative, a NAT gateway, costs 41 US dollars a month for each environment.
- The way to the two buckets stays inside AWS and is free (S3 gateway endpoint).

**Logs:** one log per part, 14 days in test and 90 in live. Each part may write only its own.

**Off when idle:** one setting, `switched_on = false`, removes the containers, the load balancer, the public addresses and the schedules. Queues, buckets, users and passwords stay. What a device sends meanwhile waits in the queue for up to 7 days. The database is paused in Tiger's console; it then costs only its storage.

### How much one consumer can do

| | Time per message | Kind |
|---|---|---|
| Our Python code, on the PC | 22 ms | measured, 600 messages of 2.7 KB |
| The same on a quarter of a processor | about 130 ms | calculated, for a processor 1.5 times slower than the PC |
| 43 database calls at 1 ms, and the database's own work | about 60 ms | from S-179 and this measurement |
| Archive and queue | about 50 ms | assumed |
| **Together** | **about 240 ms, 4 messages a second** | |

A device sends one message every 5 s. So one small consumer is enough **up to about 15 devices**, and one with a whole processor up to about 25. 100 devices (20 a second) need about 8 small ones, and the alarms have to be solved first. The first test in AWS measures this again.

### 2. The user login

- **User pool** `tank-ai-users-<environment>`, plan Essentials. Users sign in with their email address. Only an administrator creates users. Passwords have at least 12 characters. Live is protected against deletion.
- **Four groups:** `operator`, `maintenance`, `admin`, `service`.
- **App client** without a secret, as in S-113. **It lists the fields a user may change, and `custom:customer_id` is not one of them.** A test checks this.
- **The trigger** is the Lambda function of S-113, unchanged. It gets the right to write its own log and nothing else, and only our user pool may call it.
- **Until there is a screen for it,** the tech lead creates users in the AWS console: email, the customer's number, one group.
- A user who is blocked or changes customer keeps the old token for up to one hour, because the backend checks tokens without asking Cognito.

### 3. The database login

1. **Terraform makes two empty safes** in AWS Secrets Manager: `database-app` and `database-owner`. It never knows a value, so none is in its files or its state.
2. **The tech lead types the values** in the AWS console: host, port, database, user and password.
3. **At its start a container gets the values as environment settings.** The task's description shows only the name of the safe. The database address in the settings is empty, `postgresql+psycopg:///`, and the driver takes the rest from those settings (tried on the PC). So no address with a password in it exists that could end up in a log.
4. **Encrypted, with the server's certificate checked** (`verify-full`), as in S-179.

Only the web API, the consumer and the audit copy can open the first safe, only the trim the second, and only the database step both.

**The database step** does three things and can be repeated at any time:

1. `alembic upgrade head`
2. Makes the login `tankapi_app` if it is missing, and sets its password from the safe. Only a scrambled form (SCRAM) is sent, so the password is not in the database's log either.
3. `backend-role-grants.sql`

**To change the password:** new value in the safe, run the database step, restart the services.

**An update with a migration:** consumer and web API to 0, new image, database step, both back. The messages wait in the queue meanwhile. The automatic way is a later story.

### 4. The budget alert

`bootstrap-state.sh` is already the first thing that runs in a new account. Before it makes the bucket for the state, it now sets the budget. So the alert really comes first, and `terraform destroy` cannot remove it.

- Emails at 50, 80 and 100 % of the month's amount, and when the forecast passes 100 %. The forecast starts after about 5 weeks.
- Free credits are not subtracted, so that spending shows while credits still pay for it.
- Amount and email address are given at the start. The address is never in the repository.
- A second run changes the amount. The addresses are changed in the AWS console.
- **It warns, and it does not stop anything.** AWS updates the figures up to three times a day. Tiger Cloud's bill is not in it.

## Split

One issue and one pull request each. The numbers are given when the issues are created.

| Step | Story | About | Points |
|---|---|---|---|
| 1 | **S-196:** this spec and the budget alert | 100 lines | 1 |
| 2 | **The image can prepare a database:** migrations and SQL files in the image, the database step | 280 lines | 3 |
| 3 | **The backend fit for containers:** the audit copy as a daily job of its own, database connections, a clean stop | 280 lines | 2 |
| 4 | **The user login:** pool, groups, app client, trigger | 250 lines | 2 |
| 5 | **Network, load balancer, safes, logs and roles** | 350 lines | 3 |
| 6 | **The services and the daily jobs,** and the switch for test | 350 lines | 3 |

Steps 1 to 5 do not depend on each other. Step 6 needs all of them. Steps 5 and 6 are over the 300 lines we aim for, half of them tests; if they grow, they are split again.

**After gate 3,** as a story of its own: the private way to the database (VPC peering). It needs Tiger's side first.

### What each step can prove without an AWS account

| Step | Proven on the PC and in CI | Only with an account |
|---|---|---|
| 1 | The order, a second run, a wrong account, against a stand-in for `aws` | That the email arrives |
| 2 | The whole step on a real PostgreSQL, twice, with a changed password. CI builds the image and looks inside | The same on Tiger Cloud in Mumbai |
| 3 | A missed day is made up. The connections stay under the limit. A stop signal ends the consumer after its batch | That AWS stops and restarts it as expected |
| 4 | The settings, the right of the trigger, and that the customer's number is not changeable | **A real token holds customer and role, and a user is refused when changing the number** |
| 5 | Who may reach what, every role's exact rights, no value of a safe in the plan | That the containers reach queue, archive, login keys and database |
| 6 | Each part gets the settings its code asks for. `switched_on = false` leaves nothing that costs by the hour | That the containers start and stay up. Speed and size |

## Files to create or change

**S-196 (step 1):**

| File | Change |
|---|---|
| `infrastructure/bootstrap-state.sh` | The budget, before the bucket |
| `infrastructure/README.md` | The new arguments, what the alert does and does not do |
| `docs/stories/S-196-backend-on-aws.md` (new) | This spec |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-195 becomes Done |

**Steps 2 to 6,** each with the four status files:

| Step | Files |
|---|---|
| 2 | `backend/Dockerfile`, `.dockerignore`, `tankapi/migrate.py` (new), `sql/backend-login.sql`, tests, `backend/README.md`, `env.example`. **`.github/workflows/backend-docker.yml`:** its check of the image also looks for the migrations, the SQL files, the list of certificates and the start commands |
| 3 | `backend/tankapi/audit_copy.py`, `main.py`, `session.py`, `consumer.py`, `requirements.txt` (`apscheduler` goes), tests, `backend/README.md`, `env.example` |
| 4 | `infrastructure/terraform/cognito.tf` (new), `outputs.tf`, tests, `.terraform.lock.hcl` (HashiCorp's `archive` provider, which packs the function), `infrastructure/README.md` |
| 5 | `infrastructure/terraform/network.tf`, `secrets.tf`, `logs.tf` (new), `iam.tf`, `variables.tf`, `outputs.tf`, tests |
| 6 | `infrastructure/terraform/containers.tf`, `jobs.tf` (new), `variables.tf`, `outputs.tf`, both `.tfvars.example` files, tests, `infrastructure/README.md`, and an amendment to ADR-0007: Fargate, the login, the cost |

## Interfaces touched

None in `interfaces/`. No endpoint and no migration.

## Acceptance criteria

**S-196 (step 1):**

1. In a new account the budget is made before anything else. If that fails, the script stops and makes nothing.
2. A second run changes the budget to the new amount and makes no second one.
3. The script stops before the budget if the login belongs to another account.
4. The alerts are at 50, 80 and 100 % and at a forecast of 100 %. Credits are not subtracted.
5. No email address of ours and no account number is in the repository.

**Steps 2 to 6:**

6. The image alone brings an empty database to the newest state, with a login that may do exactly what `test_backend_role.py` says. A second run changes nothing.
7. No password is in Git, in Terraform's plan or state, in a log line or in an error message. A test looks for a made-up one.
8. Two web containers make no double audit copy, and a day without any container is copied later.
9. All containers together stay under the connection limit of `tankapi_app`, also while a new version replaces the old one.
10. A user cannot change `custom:customer_id`, and a token without a customer or with two roles is still refused.
11. Each part has the rights of the table above and no other. Nothing accepts a connection from the internet.
12. `switched_on = false` leaves no container, load balancer, public address or schedule.
13. `infrastructure/check.sh` and the backend component pass, with at least 80 % coverage.

## Test plan

- **Automatic:** pytest on SQLite and PostgreSQL. Terraform's own tests with a mocked AWS. CI builds the image; there is no Docker on the development PC.
- **By hand:** the bootstrap script against a stand-in, with the real `aws` command out of reach, because the PC may be logged in. Each Terraform rule is broken on purpose once, and the check has to fail. The results are written into each spec.
- **First tests in the test account, later:** the right-hand column of the table above.
- **Bench:** not needed.

## Cost

US dollars a month in Mumbai, without tax, for 730 hours. Prices from AWS's price lists of 19 Nov to 29 Dec 2026.

**This story's parts (calculated)**

| | Test, always on | Live, 5 devices | Live, 100 devices |
|---|---|---|---|
| Web API | 9 (one) | 19 (two) | 38 (two, twice the size) |
| Consumer | 9 (one) | 9 (one) | 76 (eight) |
| Public addresses, 3.65 each | 7 | 11 | 37 |
| Load balancer | 18 | 18 | 23 |
| Safes, logs, jobs, traffic to the database | 1 | 1 | 21 |
| Cognito, Lambda, scheduler, budget | 0 | 0 | 0 |
| **Together** | **about 45** | **about 60** | **about 195** |

**Test switched off: about 1. Used 40 hours a week: about 11.**

**The whole cloud**

| | Live, 5 devices | Live, 100 devices | From |
|---|---|---|---|
| These parts | 60 | 195 | above |
| Data path and archive | 21 | 434 | S-191 |
| Database on Scale | 40 to 63 | 431 to 744 | S-187, waits for the quote |
| **Together** | **about 120 to 145** | **about 1,060 to 1,370** | |

- For test, add about 4 for the data path of one device, and the database: Tiger's smallest size starts at 30 a month, less when it is paused.
- ADR-0007 estimated 370 to 860 for 100 devices. Storing ten messages in one archive object (decision 4 of S-191) would save about 230.
- **Assumed:** the size of the web API at 100 devices (about 20 open screens), 15 KB between backend and database per message, one capacity unit of the load balancer. CloudFront and alarms are not included.

## Results of S-196

On 31 Dec 2026, on a Windows PC, against a stand-in for `aws`, with the real command and any login out of reach:

| Run | Result |
|---|---|
| New account | Login checked, then the budget, then the bucket |
| Second run with another amount | The budget is changed, no second one is made |
| Login of another account | Stops, no budget and no bucket |
| AWS refuses to show or to make the budget | Stops with AWS's message, no bucket |
| Amount, email or environment missing or wrong | Stops before the first call |

The budget's calls fit AWS's own description of the service (checked without a network). **Not shown:** a real budget and a real email.

## What only the tech lead can do, later

1. Decide gate 3 and create the two AWS accounts. Check the budget in the console.
2. Run `bootstrap-state.sh` and `terraform apply`.
3. Type the values of the two safes, start the database step, and create the first users.
4. Order the database at Tiger Cloud. Ask in the quote what the private way (VPC peering) costs.
5. Get an internet domain of our own. Needed for live with the dashboard's hosting, not before.
6. **Look at the user pool of S-113 in the trial account, if it still exists.** If its app client was made with the command in that spec, users can change their own customer. Delete the pool, or never give a real user access to it.

## Out of scope

- **The next stories:** the dashboard's hosting with CloudFront and the domain, the login page, automatic deployment, and alarms, for example when a daily job fails.
- Several consumers and their scaling (decision 3), and several messages in one archive object.
- The two gaps before the first customer: the grants for claims and limits, and a way to create customers, plants and tanks.
- The scan of the image for known security holes, which ADR-0009 decision 6 asks for and which does not exist yet. Needed before live.
- Limits per plant or tank for a user (ADR-0008 decision 3), and server-sent events.

## Open questions

All eleven recommendations were approved by the tech lead on 31 Dec 2026.

1. **The split into six stories,** budget first? Recommended: yes. Each can be reviewed by itself, and the alert is the first thing an account needs.
2. **ECS with Fargate?** Recommended: yes. No server to look after. A server of our own would be cheaper, but we would have to patch it.
3. **One consumer for now?** Recommended: yes. It is enough up to about 15 devices, and with several, alarms can be lost. A story before that solves the order and adds the scaling.
4. **Public addresses without any way in, instead of a NAT gateway?** Recommended: yes. It saves about 41 a month for each environment, and nothing can connect from outside.
5. **Keep the load balancer private until the dashboard's hosting?** Recommended: yes. Nothing is open to the internet meanwhile, and no domain is needed yet.
6. **Is an unencrypted connection allowed between the load balancer and the web API?** Recommended: yes, inside our own private network only. ADR-0007 says encrypted everywhere, so step 6 writes this exception down. From the browser to the load balancer, live is encrypted; the hosting story settles how.
7. **Keep the image on GitHub, public?** Recommended: yes. It holds only the code that is public anyway, and AWS needs no password for it.
8. **May the database step set the password of `tankapi_app` from the safe?** Recommended: yes. S-179 had the tech lead type it, but once the database is private, the PC no longer reaches it.
9. **A second factor at login?** Recommended: voluntary in test, required for everyone in live, with an authenticator app. It is free, and our own staff can see every customer.
10. **The monthly budgets?** Recommended: 60 dollars for test and 120 for live with the first 5 devices. That is somewhat above the calculated cost, so a warning means something.
11. **May step 2 change `.github/workflows/backend-docker.yml`?** Recommended: yes, only its check of the image. Otherwise nobody notices when a migration is missing from it.

## PR checklist notes

Branch `feature/S-196-backend-on-aws`, title `feat(dashboard): set the budget alert before anything else (S-196)`, `Closes` the issue once it exists. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026.

- **Containers:** [Fargate regions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate-Regions.html), [Fargate network](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html), [images outside AWS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/private-auth.html), [secrets as settings](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html), [execution role](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html), [task settings](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html), [scheduled tasks](https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-targets-templated.html), [App Runner closed to new customers](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html)
- **Network and queue:** [load balancer timeouts](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html), [CloudFront to a private load balancer](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html), [CloudFront timeouts](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html), [order in standard queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues.html), [IoT Core cannot send to ordered queues](https://docs.aws.amazon.com/iot/latest/developerguide/sqs-rule-action.html)
- **Buckets:** [the free way to S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)
- **Login:** [trigger and plans](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-token-generation.html), [user fields and who may change them](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html), [app client](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CreateUserPoolClient.html), [regions](https://docs.aws.amazon.com/general/latest/gr/cognito_identity.html), [Python versions of Lambda](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)
- **Budget:** [budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html), [good practice](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-best-practices.html), [price](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)
- **Terraform:** [user pool](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cognito_user_pool), [secret without a value](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/secretsmanager_secret)
- **Tiger Cloud:** [private network](https://www.tigerdata.com/docs/use-timescale/latest/security/vpc), [pausing](https://www.tigerdata.com/docs/use-timescale/latest/services/service-management), [prices](https://www.tigerdata.com/pricing)
- **AWS price lists for `ap-south-1`:** [ECS and Fargate](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/current/ap-south-1/index.json) (0.04256 per processor-hour, 0.004655 per GB-hour), [load balancer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/current/ap-south-1/index.json) (0.0239 per hour, 0.008 per unit), [public addresses and peering](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/ap-south-1/index.json) (0.005 per hour, 0.01 per GB), [NAT gateway](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) (0.056 per hour), [Secrets Manager](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSSecretsManager/current/ap-south-1/index.json) (0.40 each), [logs](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-south-1/index.json) (0.67 per GB after 5 GB free), [Cognito](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCognito/current/ap-south-1/index.json), [scheduler](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSEvents/current/ap-south-1/index.json)
