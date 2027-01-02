# S-208: The dashboard's hosting on AWS, as code

- **Story ID:** S-208 (issue [#445](https://github.com/GamitPrince/tank-controller/issues/445)). Points: 3 for step 1, about 11 with the steps that follow.
- **Status:** the tech lead approved the plan on 1 Jan 2027, with all eight recommendations. Step 1 is built: the page (this story) and its headers ([S-211](S-211-page-headers.md))
- **Component:** `infrastructure/`. Title scope `dashboard`, as in S-196 to S-206
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, `backend/` and the dashboard's code are not changed.

## Goal

The Terraform files describe how people reach the dashboard: the page from a private bucket, and the API under the same address, both through CloudFront.

This is code only. Nothing is applied, no AWS account is touched and nothing is bought.

## Phase check

Phase 1, read-only for plant data. This decides who can open the page and the API. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0008, decision 8:** a static page from AWS storage with a content delivery network, and the API behind the same address.
- **ADR-0007:** Mumbai. Encrypted everywhere, with **one exception:** load balancer to web API (amendment of 1 Jan 2027). **Gate 3 is open, so nothing is deployed and nothing is bought.**
- **ADR-0009:** Terraform, separate test and live; test may be switched off when idle.
- **S-196, S-200, S-205:** the load balancer is private and accepts nobody yet. `switched_on = false` removes everything that costs by the hour.
- **S-204:** what differs between test and live comes from `/config.json`. The page needs a strict rule about which scripts may run.

## What was found

Read in the code, tried on the PC, or read in AWS's documentation and price lists on 1 Jan 2027.

| Finding | Effect | Where it is solved |
|---|---|---|
| **CloudFront's own "error page" setting counts for the whole address.** The usual recipe for apps like ours turns every 403 and 404 into the start page | **The API's "you may not see this" would arrive as "OK" with the start page** | Step 1: a small function for the page's addresses only |
| **Switching off in the usual way would fail.** Terraform removes the way to the load balancer first and tells CloudFront afterwards (tried with stand-ins). AWS refuses to delete it while CloudFront still uses it | `switched_on = false` stops with an error | Step 3: one setting, `create_before_destroy`, turns the order round (tried) |
| **A second AWS provider, the usual way to reach another region, makes Terraform's tests leave the mock.** Every test file that does not replace it too contacts the real AWS, with whatever login the PC has (happened in a draft, see Results) | Tests could reach a real account | No second provider: each resource can name its region itself (tried). Step 1 also lets `check.sh` hide any AWS login |
| **Without a domain of our own, CloudFront cannot reach the load balancer encrypted.** It wants a certificate from a public authority, and nobody issues one for AWS's own names | A second unencrypted connection would be needed | Decision 1 |
| Without a domain, old encryption (TLS 1.0) cannot be turned off for browsers either | Weak point in any customer's audit | Decision 1 |
| **The web API closes a silent connection after 5 s, the load balancer after 60 s.** AWS advises the opposite | Now and then a request fails with 502 | Step 3, one option in the start command in `containers.tf` |
| The web API also serves a description of itself, `/docs` and `/openapi.json`, without a login | Not secret, but nobody needs it | Only `/v1/*` is forwarded |
| A finished build is `mock` by default and shows made-up data | **Uploaded by mistake, it would show invented values as a plant's** | Step 4: the script builds with `login` itself |
| The page asks for a symbol, `/favicon.svg`, that is not in the repository | An error line in the browser's console, nothing else | Not here: a small dashboard fix |
| A page that stays open never loads a new version by itself, not even after the sign-out | An old version can run on a tablet for weeks | Not here: a question for the login steps, for example to reload at sign-out |

## Design

### 1. The page

```
Browser ──HTTPS──> CloudFront ──HTTPS──> private bucket         /, /assets/*, /config.json
                       └───────HTTPS──> private load balancer ──> web API      /v1/*
```

- **The bucket** `tank-ai-dashboard-<environment>-<account ID>` is private and encrypted. Only our own CloudFront distribution may read it, and nobody may list it.
- **Addresses inside the app** such as `/alarms` work after a reload: a CloudFront function of a few lines answers every address without a dot in its last part with `index.html`. A missing file stays an error, so a missing `/config.json` shows "The dashboard is not set up".

| File | How long it is kept | Effect |
|---|---|---|
| `/assets/*` | 1 year. The name changes with the content | Fast, and never wrong |
| `index.html` | CloudFront 1 second, browser asks each time | A new version arrives at the next load |
| `/config.json` | The same; the page itself never takes a stored one | A new setting arrives at the next load |

- **Old files stay in the bucket,** so a page that is still open finds what it asks for. A version is 0.7 MB. Nothing has to be cleared from CloudFront.
- **`/config.json` is written by Terraform,** which knows the user pool. The tank and the device are two settings. Until both are given, the file does not exist.
- **Uploading, by hand for now:** `infrastructure/publish-dashboard.sh`. It checks the account, refuses uncommitted changes, builds in `login` mode, and uploads the files first and `index.html` last. It never deletes anything and never touches `/config.json`. To go back, run it from the older commit.

### 2. The API

- **Only `/v1/*`** goes to the load balancer, with all headers, including the token. `/health` and `/docs` do not.
- **Nothing is kept:** CloudFront's cache is off for it, and browsers are told the same (`no-store`).
- **All methods are allowed.** The dashboard only reads today, but acknowledging an alarm, limits, thresholds and claims need POST and PUT, and there is no other way in. They are records in the cloud and never reach a device.
- **The load balancer's only way in** is port 443 from AWS's list of CloudFront addresses. It has no public address, so only a CloudFront connection made in our own account leads to it. AWS also offers a narrower group of its own, but it exists only after the first start, which Terraform handles badly.

**With `switched_on = false`:**

| | |
|---|---|
| Stays | CloudFront, bucket, certificates, address, users |
| Removed | The way to the load balancer, with the load balancer |
| A user sees | The page, and the sign-in works. Then **"The server is not available"**, because CloudFront itself answers `/v1/*` with 503 |
| Costs | Nothing by the hour; 0.50 a month for the address |
| On again | Up to about half an hour longer than today: AWS names up to 15 minutes for the new way, and about 15 for a change of CloudFront |

With `paused = true` the load balancer stays and answers 503 by itself.

### 3. Encryption

| From | To | |
|---|---|---|
| Browser | CloudFront | HTTPS, TLS 1.2 or newer. HTTP is sent on to HTTPS, and browsers remember it for a year |
| CloudFront | Bucket | HTTPS |
| CloudFront | Load balancer | HTTPS, with a certificate for our address |
| Load balancer | Web API | Not encrypted, the one exception of ADR-0007 |

**So no second exception is needed, if we have a domain.** Without one:

| Way | Costs | Downside |
|---|---|---|
| **A domain** (recommended) | 28 to 72 a year at AWS | Has to be bought before the first start |
| CloudFront's own name, second exception | 0 | Plant data, and the login token with every request, travel unencrypted between CloudFront and the load balancer. AWS calls this way private, but its page does not promise encryption. TLS 1.0 stays possible for browsers |

### 4. The address

One domain for both: live is the domain itself, test is `test.` in front of it. In the repository it is always `example.com`.

- **Who:** the tech lead buys it, after gate 3, best at Route 53 in the live account. That also makes the entry for the address (the "hosted zone"). Credits do not pay for a domain.
- **For test:** the tech lead makes a zone for `test.<domain>` in the test account and copies its four name servers into the live zone. Once.
- **Prices a year at AWS:** `.com` 72, `.in` 41, `.org` 28. Other sellers may be cheaper; not checked.
- **Certificates:** two, both free, made and renewed by AWS without us: one in North Virginia for CloudFront, which accepts no other region, and one in Mumbai for the load balancer. Terraform proves the ownership through the zone.
- **Without a domain** everything here can be written and tested. Only the first `apply` needs it.

### 5. Security

**Which scripts may run.** The whole rule, with no exception in it:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
connect-src 'self' https://cognito-idp.ap-south-1.amazonaws.com;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

Tried with today's build in a browser: six pages, with charts and the tank picture, work without one refusal, and a request to a foreign address is blocked. **The login screens come later and must pass it too:** the steps of S-204 should be tried against this rule.

**Other headers:** HTTPS only for a year, no guessing of file types, no framing, no address passed on to other sites, no camera, microphone or location, and "do not list me" for search engines.

**A web application firewall: not now.** Every `/v1` request needs a token, sign-in goes to Cognito and not through CloudFront, and AWS's basic protection against floods is free and always on. What is missing is a limit for somebody who sends millions of requests to run up our bill: 1.20 dollars for each million, and the budget alert only warns. A firewall with two rules, one of them a limit per address, costs about 9 a month in live with 5 devices and 20 with 100. **Recommended: a small story before the first customer uses live.**

**Should everybody reach test?** Recommended: yes, with the login as the door.

| Way | Costs | Downside |
|---|---|---|
| **Login only** (recommended) | 0 | The page itself can be seen; its code is public anyway |
| Only certain internet addresses | 0 | Addresses at home and on phones change, and then we lock ourselves out |
| Only certain countries | 0 | Keeps nobody out who means it |
| A second password in front | 0 | Uses the same header as our login token, so the two get in each other's way |

Two rules with it: test holds made-up data only, never a customer's, and it is switched off when idle.

### 6. Logs

**Recommended: on, in a private bucket of its own in Mumbai. 180 days in live, 14 in test.** Without them nobody can say later who tried what. Writing them is free.

- **In them:** time, address of the visitor, method, path, answer, size, duration, kind of browser.
- **Left out:** what follows the `?`, the page the visitor came from, cookies. Headers are never in them, so no token. Email addresses and passwords never pass CloudFront.
- **Personal data:** the visitor's internet address, and with it roughly who looked at which tank and when. Only the owner of the account can read them, and they are deleted by themselves.
- **Why 180 days:** an Indian rule (CERT-In, 28 Apr 2022) asks companies to keep logs for 180 days. Whether it applies to us is **[Confirm]** by the tech lead, with a lawyer if needed. If so, the backend's own logs (90 days today) need the same, in a story of its own. This is read from summaries, not from the rule itself, whose site did not answer.

## Split

One issue and one pull request each. Numbers are given when the issues are created. Step 1 grew over 400 lines and was split, as agreed below.

| Step | Story | About | Points |
|---|---|---|---|
| 1 | **S-208: The page.** Bucket, CloudFront, the function for the app's addresses. `/v1/*` answers 503 | 440 lines, measured | 3, both |
| 1b | **S-211: The headers,** with the rule about which scripts may run | 120 lines, measured | |
| 2 | **The address.** Domain setting, two certificates, entries in the zone, HTTPS at the load balancer | 240 lines | 2 |
| 3 | **The API.** The way to the load balancer, its way in, `/v1/*`, the switch, the 5-second fault | 300 lines | 3 |
| 4 | **Settings and upload.** `/config.json`, `publish-dashboard.sh`, the guide for the first start | 300 lines | 2 |
| 5 | **Logs.** Bucket, selection of fields, deletion | 180 lines | 1 |

- **About half of it is tests.** Estimated, not measured: S-202 and S-205 together were 870 lines instead of 350, and S-204's first step was twice its estimate. A step that grows over 400 is split again.
- **Order:** 1, 2, 3. Step 1b comes right after 1. Step 4 and step 5 need only step 1, and can be built beside 2 and 3. All change the same four status files.
- **Beside other work:** S-207 and the later login steps change `dashboard/`, S-209 changes `backend/`. Neither touches these files, except that the last login step changes one sentence in `infrastructure/README.md`.
- **Step 4 waits for S-207,** which puts `package-lock.json` into the repository. Without it two builds of the same commit can differ.

**What waits for gate 3:** buying the domain and every `apply`. Nothing in the five steps.

**What later stories get from this**

| Story | Needs |
|---|---|
| Automatic deployment | The bucket's name as an output, and the order of the upload. A role that may add files to this bucket, and nothing else: nothing has to be deleted or cleared |
| Alarms | The distribution's ID. CloudFront's figures are kept in North Virginia, not in Mumbai. Worth an alarm: errors above a few per cent, and far more requests than usual |
| Live updates (ADR-0008, decision 5) | CloudFront cuts a silent connection after 30 s, so the backend has to send a sign of life |

## Files to create or change

| Step | Files |
|---|---|
| 1 | `infrastructure/terraform/hosting.tf` (new), `outputs.tf`, `infrastructure/cloudfront/page.js`, `switched_off.js` (new) with a test that runs them in Node, `tests/hosting.tftest.hcl` (new), `infrastructure/check.sh` (hides any AWS login, runs the Node test); made-up addresses in the other test files that need them, and the lists in `services.tftest.hcl` and `parts.tftest.hcl` |
| 1b | `hosting.tf`, `tests/hosting.tftest.hcl`, and the same two lists |
| 2 | `infrastructure/terraform/address.tf` (new), `variables.tf`, `network.tf` (listener 443), `hosting.tf`, both `.tfvars.example` files, `tests/address.tftest.hcl` (new), `network.tftest.hcl` |
| 3 | `infrastructure/terraform/hosting.tf`, `network.tf` (the way in), `containers.tf` (start command), tests: `hosting`, `network` (names the second way in), `services`, `containers`. `docs/adr/ADR-0007-cloud-architecture.md`, `ADR-0008-backend-and-dashboard.md` (amendments). `AGENTS.md`: the rule about `network.tf` |
| 4 | `infrastructure/terraform/dashboard_settings.tf` (new), `variables.tf`, both `.tfvars.example` files, `infrastructure/publish-dashboard.sh` (new) with a test against a stand-in for `aws`, `infrastructure/README.md`, `dashboard/README.md` |
| 5 | `infrastructure/terraform/hosting_logs.tf` (new), `tests/hosting_logs.tftest.hcl` (new), `buckets.tftest.hcl` (today it forbids expiry in **every** bucket; it must keep doing so for the archive and the audit copy), `infrastructure/README.md` |
| Each | `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, this spec |

## Interfaces touched

None in `interfaces/`. No endpoint and no migration.

## Acceptance criteria

1. Only our CloudFront distribution can read the page's bucket, and nobody can list it or make it public.
2. An address inside the app gives the start page. A missing file, also `/config.json`, and every error of the API stay errors.
3. Only `/v1/*` reaches the load balancer. Nothing of it is kept in CloudFront or in the browser, and the token arrives.
4. The load balancer stays private and accepts only CloudFront on port 443. Nothing else in the network changes.
5. Every connection up to the load balancer is encrypted with TLS 1.2 or newer. HTTP is sent on to HTTPS.
6. Every answer of the page carries the script rule above, with Cognito's address in our region as the only foreign one.
7. `switched_on = false` leaves nothing that costs by the hour, `/v1/*` answers 503, and the order of removal is the one AWS needs. On again brings everything back under the same address.
8. The upload script stops for the wrong account, for uncommitted changes and for a failed build. It uploads `index.html` last, deletes nothing and never uploads made-up data.
9. The logs hold no token and nothing after the `?`, and end after 180 or 14 days. The archive and the audit copy still never expire.
10. No domain, account number or ID of ours is in the repository. No test needs an AWS login or can use one.
11. `infrastructure/check.sh` passes.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS; the two CloudFront functions run in Node; the upload script against a stand-in for `aws`.
- **By hand:** each rule is broken on purpose once, in a copy, and a test has to fail. The list goes into each step's results. Among them: an open bucket, the error-page setting, `/v1` kept in the cache, a second way in, HTTP to the load balancer, a wider script rule, the wrong order when switching off. The finished build is opened in a browser with the exact headers from Terraform.
- **Bench:** not needed.

**Without an AWS account and with one**

| Proven without | Only with an account, so among the first tests there |
|---|---|
| The files are valid, and every setting is as planned | That AWS accepts the whole of it |
| What the two functions answer | That CloudFront runs them the same way |
| The page works under the script rule | The sign-in under it, with the real Cognito |
| Terraform's order when switching off | **That AWS really lets go of the old way in time,** and how long on and off take |
| The upload's order and refusals | A new version arrives, and an open page goes on working |
| | The certificates are issued, and both connections are encrypted |
| | The token arrives, a 403 stays a 403, and nothing reaches the load balancer another way |
| | What is in the logs, and the first bill |

## Cost

US dollars a month in addition to S-196, without tax, for 730 hours. Prices from AWS's price lists of 3 to 18 Dec 2026 and its pages on 1 Jan 2027.

| | Test | Live, 5 devices | Live, 100 devices |
|---|---|---|---|
| CloudFront, requests | 0 | 0 (3.2 million) | 13 (21 million) |
| CloudFront, data | 0 | 0 (about 12 GB) | 0 (about 75 GB) |
| Way to the load balancer, certificates, functions | 0 | 0 | 0 |
| The address (zone) | 0.50 | 0.50 | 0.50 |
| Page and logs in storage | under 0.10 | under 0.50 | 1 |
| The domain, `.com` at AWS, for both | | 6 | 6 |
| **Together** | **about 1** | **about 7** | **about 21** |
| With a firewall, later | | +9 | +20 |

**Test switched off: 0.50.** S-196's figures (about 45 always on, about 1 off) stay as they are.

- **Free each month:** 1 TB, 10 million requests and 2 million function calls. After that 1.20 for a million requests in India.
- **Assumed:** 3 open screens with 5 devices and 20 with 100, day and night. A screen asks for the newest values and the alarms every 5 s (read in the code), so about 1 million requests a month. About 3.5 KB an answer, estimated from the fields.
- **AWS's fixed-price plans** (free, 15, 200 or 1,000 a month) do not fit: the way to a private load balancer and our own headers come only with the one for 200.

## What only the tech lead can do, later

1. Decide gate 3.
2. Buy the domain, and make the zone for test.
3. Fill in the domain, and after the first device is claimed the tank and the device.
4. `terraform apply`, then run the upload script.
5. Clear up whether the 180-day rule applies to us.

## Results

### Step 1, 1 Jan 2027

- **AWS's two rules for keeping files are named by their number,** not looked up by name: a mocked AWS gives no number back, so the test could not have seen a wrong one.
- **Broken on purpose, each caught by a test:** a bucket that can become public, one that any distribution may read, that may be listed, that accepts unencrypted connections or that Terraform may empty; requests without a signature; an error page for the whole address; `/v1` kept in the cache, on another path, without its function or open for HTTP; the page open for HTTP or for more methods; a second AWS provider. In the two functions: every address turned into the start page, only `/` turned into it, 200 instead of 503, an answer that may be kept.
- **In a browser:** the finished build behind a stand-in for CloudFront that runs the two real functions. `/alarms` and `/live` open directly. A missing file and a missing `/config.json` stay errors, and `/v1/*` answers 503. Tried together with the headers of S-211: no refusal in the console.
- **The login is hidden:** with a made-up login on the PC and a test that leaves the mock, Terraform called AWS's login service without `check.sh` and found no login with it. The network was blocked for this.
- **Not tried:** anything on real AWS.

### The plan, 1 Jan 2027

Tried in a temporary folder, nothing of it kept in the repository:

- **A rough draft of all of it** is valid with the AWS provider we use (6.75.0), and passes with a mocked AWS, switched on and off.
- **Today's tests and the draft:** of the 16 tests in the three files about buckets, network and services, only the list of free resources fails, as it should. The other five files were not tried.
- **The order when switching off,** with Terraform 1.17.3 and stand-ins: wrong without `create_before_destroy`, right with it.
- **The script rule** in a browser, as described above.
- **An accident without damage:** an earlier version of the draft used a second AWS provider, and three test files then asked the real AWS who was logged in. The login was made up ("x"), the PC's own was out of reach, and AWS refused. Nothing was read or changed. This is the reason for the third finding.

## Out of scope

Automatic deployment, alarms, the login screens, changes to the backend, the private way to the database, the firewall, several tanks in one dashboard, and anything on real AWS.

## Decisions

The tech lead approved all eight recommendations on 1 Jan 2027. Whether the Indian 180-day rule applies to us is still **[Confirm]**.

1. **A domain of our own, for test and live?** Recommended: yes, one for both, bought after gate 3. Everything up to the load balancer is then encrypted, and test is built like live. S-196 expected to need it for live only. Without one for test, ADR-0007 needs a second exception, and step 2 about 40 lines more for two ways.
2. **The split into five stories?** Recommended: yes, in the order above.
3. **May everybody reach the test page?** Recommended: yes, with the login as the door, made-up data only, and switched off when idle.
4. **A firewall now?** Recommended: no, but as a small story before the first customer uses live, for about 9 a month.
5. **Logs of the requests, with the visitors' addresses?** Recommended: yes, 180 days in live and 14 in test. Please clear up whether the Indian 180-day rule applies to us.
6. **What stays when test is switched off?** Recommended: the page stays and says "The server is not available". It costs nothing, and the address stays the same.
7. **Upload by hand with a script until the automatic deployment?** Recommended: yes. Typed by hand, a build with made-up data could get online.
8. **All methods for `/v1/*`, or reading only?** Recommended: all. Otherwise nobody can set limits or claim a device in the cloud.

## PR checklist notes

Step 1: branch `feature/S-208-dashboard-hosting`, title `feat(dashboard): host the dashboard's page (S-208)`, `Closes #445`. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **CloudFront:** [way to a private load balancer](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) (Mumbai, 15 minutes, way in) and [deleting it](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_DeleteVpcOrigin.html), [private bucket](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html), [what is forwarded](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html), [the token](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/add-origin-custom-headers.html), [caching](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html) and [how long](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html), [error pages](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/creating-custom-error-pages.html), [function for single-page apps](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/example_cloudfront_functions_url_rewrite_single_page_apps_section.html), [headers](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/understanding-response-headers-policies.html), [fixed-price plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html)
- **Encryption:** [HTTPS to the load balancer](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-cloudfront-to-custom-origin.html), [certificates and their region](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html), [proof of ownership](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html), [zone with a new domain](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/domain-register.html)
- **Load balancer and web API:** [silent connections](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html), [uvicorn's 5 seconds](https://github.com/Kludex/uvicorn/blob/main/docs/settings.md), [size of CloudFront's address list](https://docs.aws.amazon.com/vpc/latest/userguide/working-with-aws-managed-prefix-lists.html) (55 entries)
- **Logs:** [CloudFront's logs](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/standard-logging.html) (fields, another region, free to a bucket), the 180-day rule: [government notice](https://pib.gov.in/PressReleasePage.aspx?PRID=1820904), [a law firm's summary](https://nishithdesai.com/research-and-articles/hotline/technology-law-analysis/cert-in-releases-faqs-explaining-the-direction-on-cybersecurity-6139)
- **Terraform provider 6.75.0:** [distribution](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cloudfront_distribution) (TLS 1.0 with CloudFront's own name), [way to the load balancer](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cloudfront_vpc_origin), [function](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cloudfront_function), [log delivery](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cloudwatch_log_delivery)
- **Prices:** [CloudFront](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/) and its [price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudFront/current/index.json) (India: 0.0120 for 10,000 requests, 0.109 per GB), [firewall](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/awswaf/current/index.json) (5 for the list, 1 for each rule, 0.60 for a million requests) and [blocked requests are free in CloudFront](https://aws.amazon.com/about-aws/whats-new/2024/10/amazon-cloudfront-charges-requests-blocked-aws-waf/), [Route 53](https://aws.amazon.com/route53/pricing/) (0.50 for a zone), [domains](https://d32ze2gidvkk54.cloudfront.net/Amazon_Route_53_Domain_Registration_Pricing_20140731.pdf) (of 12 Nov 2026), [storage in Mumbai](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-south-1/index.json) (0.025 per GB), [certificates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/ACM/current/ap-south-1/index.json) (0)
