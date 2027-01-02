# S-211: The dashboard's hosting: the headers

- **Story ID:** S-211 (issue #446, second half of step 1 of [S-208](S-208-dashboard-hosting.md)). Points: part of the 3 for that step
- **Status:** approved by the tech lead on 1 Jan 2027 with S-208. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, the backend and the dashboard are not changed.

## Goal

Every answer that CloudFront gives tells the browser which scripts may run and where the page may connect to, so that a foreign script cannot read a login. Code only: nothing is applied and no AWS account is touched.

## Phase check

Phase 1, read-only for plant data. These are headers for the browser. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-208, section 5:** the script rule and the other headers below.
- **S-208, split:** a step over 400 lines is split again, so this is a story of its own.
- **S-204:** the login is kept in the page's memory, so the rule is its most important protection.

## Design

The whole script rule, in one line in the header `Content-Security-Policy`:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
connect-src 'self' https://cognito-idp.ap-south-1.amazonaws.com;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

| Header | Page | `/v1/*` |
|---|---|---|
| The script rule | yes | yes |
| HTTPS only, for a year | yes | yes |
| No guessing of file types, no framing, no address passed on to other sites | yes | yes |
| Not for search engines | yes | yes |
| No camera, microphone or location | yes | |
| `Cache-Control: no-store`, so a browser keeps no answer | | yes |

CloudFront replaces what the bucket or the web API says about the same headers.

**What it means for the sign-in screens of S-204**

| Works | Refused |
|---|---|
| A form that the page handles itself (`preventDefault`) | A form that the browser sends by itself |
| React's `style={…}` and our own style file | `<style>` in the page, `style="…"` in HTML text |
| A QR code drawn as SVG or on a canvas | A QR code as an image with a `data:` address |
| Calls to our own address and to Cognito in Mumbai | Any other address, fonts and scripts from elsewhere |

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/hosting.tf` | The two sets of headers, and their place in the distribution |
| `infrastructure/terraform/tests/hosting.tftest.hcl` | One new test; the headers in the test of the way |
| `infrastructure/terraform/tests/parts.tftest.hcl`, `services.tftest.hcl` | The new resource in their lists |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `S-208-dashboard-hosting.md` | This story; S-208 becomes Done |

## Interfaces touched

None.

## Acceptance criteria

1. Every answer of the page carries the script rule, with Cognito's address in our region as the only foreign one and no exception for inline scripts or styles.
2. Every answer carries the other headers of the table, and a browser keeps no answer of the API.
3. Each rule, broken on purpose, makes a test fail, and `infrastructure/check.sh` passes.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, in a copy. The finished page is opened in a browser with the script rule from the Terraform file.
- **Only with an account, so among the first tests there:** the headers arrive, also with the 503 that the function gives; the sign-in works with the real Cognito.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login in reach:

- **`check.sh`:** passes, 54 Terraform tests, one of them new, and the 3 of the functions.
- **Broken on purpose:** 12 faults, one at a time in a copy, and each made a test fail: inline scripts allowed, connections to anywhere, the headers missing for the page, the page's set for the API, framing allowed, the address passed on, file types guessed, the camera allowed, found by search engines, a minute instead of a year, the API's answers kept, and a header that the web API could weaken.
- **In a browser, today's page:** three screens, with charts and the tank picture, without one refusal.
- **In a browser, a trial page with the sign-in of S-207:** a form, the library's password proof, a QR code as SVG, and the link that opens the authenticator app are not refused. The network was replaced, so nothing reached Cognito. A foreign address and a `data:` image were tried on purpose and refused.

## Out of scope

The sign-in screens, the address, the API, and a report when the rule refuses something.

## Open questions

None.

## PR checklist notes

Branch `feature/S-211-page-headers`, title `feat(dashboard): add the headers of the page (S-211)`, `Closes #446`. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027: [response headers in CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/understanding-response-headers-policies.html), [the same in Terraform provider 6.75.0](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cloudfront_response_headers_policy).
