# Tank-AI infrastructure

The cloud setup on AWS as Terraform files (ADR-0007, ADR-0009). **Nothing here has ever been applied, and nothing may be until gate 3 of ADR-0007 has passed.** Only the tech lead logs in to AWS; agents never do.

| Path | What it is |
|---|---|
| `terraform/` | The Terraform files: the way from a device to the queue, and the buckets for the raw archive and the audit copy (design: [S-191](../docs/stories/S-191-aws-data-path.md)), the user login ([S-199](../docs/stories/S-199-user-login.md)), the backend's network ([S-200](../docs/stories/S-200-network.md)), its safes, logs and roles ([S-201](../docs/stories/S-201-safes-logs-roles.md)), and its containers ([S-202](../docs/stories/S-202-backend-containers.md)) |
| `terraform/tests/` | Terraform's own tests, with a mocked AWS |
| `check.sh` | The check below |
| `bootstrap-state.sh` | Runs first in a new account: sets the budget alert, then makes the bucket for Terraform's state |
| `terraform-test.tfvars.example`, `terraform-prod.tfvars.example` | The settings of each environment, as templates |
| `cognito/` | The Lambda function for the login tokens (S-113). Terraform packs it |

## Check the files

No AWS account and no login are needed. With Terraform 1.17.3, the version that CI uses:

```bash
bash infrastructure/check.sh
```

It checks the format, validates the files and runs the tests. If `terraform` is not on the PATH, name it with `TERRAFORM=/path/to/terraform`. The first run downloads the AWS provider, 179 MB, or 0.8 GB unpacked, into `terraform/.terraform/`, which Git ignores.

The `infrastructure` job in `.github/workflows/ci.yml` runs the same script on every pull request that changes this folder, and a failure blocks the merge. GitHub deploys nothing.

## Versions

`terraform/.terraform.lock.hcl` fixes the exact versions of the two providers, `aws` and `archive`, and their checksums. To change it, run this in `terraform/` and commit the file. The second command is needed because CI runs on Linux: `init` alone records only the system it runs on, and the CI job then fails.

```bash
terraform init -backend=false -upgrade
terraform providers lock -platform=windows_amd64 -platform=linux_amd64
```

Terraform's own version is in `ci.yml`, with its checksum.

## Set up an environment

For the tech lead, after gate 3, once for each of the two AWS accounts. The example is `test`; for live, write `prod` and its own account. Replace `123456789012` with the ID of the account, and work from `infrastructure/`.

1. Set the monthly budget and make the bucket for the state. Give the budget in US dollars and the email address for its alerts. The script stops if the login or the bucket belongs to another account, and can be run again. It makes the bucket in Mumbai unless `AWS_REGION` says otherwise.

   ```bash
   bash bootstrap-state.sh test 123456789012 50 name@example.com
   ```

   Emails come at 50, 80 and 100 % of the budget, and when AWS expects the month to pass 100 %, which it can only tell after about 5 weeks. **The alert warns and does not stop anything.** AWS updates the figures up to three times a day. Free credits are not subtracted, so spending shows while they still pay for it. Tiger Cloud's bill is not in it. To change the amount, run the script again; to change the addresses, use the AWS console.

2. Copy the settings and fill in the account ID and the certificate of our own CA for this environment, never its key ([how the CA is made](../docs/certificate-authority.md)), and [the image's checksum](#the-image). Git ignores the copy; never commit it.

   ```bash
   cp terraform-test.tfvars.example terraform-test.tfvars
   ```

3. Connect Terraform to the state. When changing between test and live, add `-reconfigure`.

   ```bash
   cd terraform
   terraform init \
     -backend-config="bucket=tank-ai-terraform-state-test-123456789012" \
     -backend-config="key=terraform-test.tfstate" \
     -backend-config="region=ap-south-1"
   ```

4. Look at the plan, and apply it only if it is what you expect.

   ```bash
   terraform plan -var-file=../terraform-test.tfvars -out=tfplan
   terraform apply tfplan
   ```

5. Type the values of [the two safes](#the-safes-for-the-database-logins).

6. Run [the database step](#the-database-step). The tables and the login have to be there before the backend starts.

Terraform refuses to run if the login belongs to another account than `aws_account_id`.

## The containers

Five, all from the same image: the web API, the consumer, the daily audit copy, the daily trim, and the database step. So far Terraform only describes them. What starts the first four is S-205.

### The image

GitHub builds the image on every merge to `develop`. Its checksum is in the log of the `docker` job, in the line that starts with `sha-` and holds `digest: sha256:…`. Write the whole name into the settings:

```
backend_image = "ghcr.io/gamitprince/tank-controller/backend@sha256:<64 digits>"
```

A tag is refused, because it can be moved to another image.

### The database step

It brings the tables to the newest version and sets the password and the rights of `tankapi_app`. It can be repeated at any time. In `terraform/`:

```bash
eval "$(terraform output -raw database_step_command)"
aws logs tail /ecs/tank-ai-database-step-test --follow --since 10m
```

It is done when the log says `The login tankapi_app has its password and its rights.` If no log appears after two minutes, the container did not start, for example because a safe is empty: the reason is in the AWS console under ECS, cluster `tank-ai-test`, stopped tasks.

`terraform destroy` leaves the descriptions of the containers (ECS task definitions) in the account. They cost nothing.

## Devices

A device whose certificate was signed by our CA registers itself at its first connection. Its device ID is the common name in the certificate. The very first attempt may be refused; the device tries again by itself.

**To block a device,** set its certificate to "inactive" in IoT Core. Never delete the certificate: the device would register itself again. Signing, renewing and blocking step by step: [docs/certificate-authority.md](../docs/certificate-authority.md).

## Users

Until there is a screen for it, the tech lead creates users by hand, in the AWS console under Cognito, user pool `tank-ai-users-<environment>`:

1. Create the user with the email address as the login name, marked as verified. Let Cognito send the invitation; the temporary password in it works for 7 days.
2. Open the user and set the field `custom:customer_id` to the customer's number, the `id` in the database table `customers`: digits only, no leading zero. **Our own staff get no number.** Check it twice: a wrong number shows the user another customer's data.
3. Add the user to **exactly one** group: `operator`, `maintenance` or `admin` for a customer's user, `service` for our own staff, who see every customer. Without a group, or with two, the backend refuses the user.

A user can change their own name and nothing else. In live, everybody needs an authenticator app and sets it up at the first login; in test it is voluntary. There is no login page yet.

| What happened | What to do |
|---|---|
| Somebody leaves, or must be blocked | Disable the user. A token that is already out works for up to one more hour |
| Another customer or role | Change the number or the group. It counts from the next token on, so within an hour |
| Password forgotten | Users cannot reset it themselves, and "reset password" does not work in this pool. Set a new temporary one: `aws cognito-idp admin-set-user-password --user-pool-id <pool> --username <email> --password <temporary> --no-permanent` |
| Phone with the authenticator app lost | `aws cognito-idp admin-delete-software-token --user-pool-id <pool> --username <email>`. The user sets up a new one at the next login |

**Never add an app client without a list of the fields that users may change** (`write_attributes`), and never put `custom:customer_id` on that list. AWS otherwise lets users change their own customer.

`terraform output backend_login_settings` shows what the backend needs to check the tokens.

## The safes for the database logins

Terraform makes two empty safes in AWS Secrets Manager. The tech lead types the values, in the AWS console under Secrets Manager, as key/value pairs with exactly these five names:

| Name | `tank-ai-database-app-<environment>` | `tank-ai-database-owner-<environment>` |
|---|---|---|
| `host`, `port`, `database` | From Tiger Cloud | The same |
| `user` | `tankapi_app` | The owner of the tables, from Tiger Cloud |
| `password` | A long random one that you choose: plain letters, digits and signs, no umlauts or accents | From Tiger Cloud |

- **Never put a value into a Terraform file, a `.tfvars` file or an issue.** Terraform would write it into the plan and the state.
- No container starts while the safe it needs is empty.
- **To change a password:** for the owner, change it in Tiger Cloud first. Save the new value in the safe. For `tankapi_app`, then run the database step, which sets it in the database. Restart the containers: they read a safe only when they start.
- A deleted safe can be brought back for 30 days, and its name stays taken for that time.

Each part of the backend writes its own log, `/ecs/tank-ai-<part>-<environment>` in CloudWatch.

## Who reaches the backend

Nobody from outside: the load balancer is private, and the containers accept no connection from the internet, although they have a public address for the way out. To keep it so, **never add a rule that lets something in** to `network.tf` without the tech lead's decision; a test fails then.

## Messages that did not get through

| Queue | What is in it |
|---|---|
| `tank-ai-rule-errors-<environment>` | What the topic rule could not put into the ingest queue, with the reason |
| `tank-ai-ingest-dlq-<environment>` | What the backend could not store in 5 tries |

Both keep a message for 14 days. The second counts from the first arrival in the ingest queue. Nothing reads them by itself and no alarm exists yet, so look at both from time to time. The devices do not send these messages again.

## The write-once buckets

| Bucket | What is in it | Lock in live | Lock in test |
|---|---|---|---|
| `tank-ai-archive-<environment>-<account ID>` | Every original message, refused ones under `refused/`. After 90 days the only copy of the readings | Governance, 3650 days | Governance, 1 day |
| `tank-ai-audit-<environment>-<account ID>` | One file a day with the audit trail | Compliance, 365 days | Compliance, 1 day |

The backend may only add objects. Nothing expires: when a lock ends, the object stays. The settings the backend needs are in `backend/env.example`; `terraform output` shows the names of the buckets.

- **Archive:** to delete an object before its time, for example when a customer leaves, the owner of the account needs the right `s3:BypassGovernanceRetention`. No role in these files has it. Give it for that task only and take it back.
- **Audit copy:** nobody can delete an object before its time, not even the owner of the account. So try the copy in test before it is switched on in live.
- `terraform destroy` cannot remove a bucket that still holds something. The lock of a bucket can never be turned off.

## The state

The state is in S3: encrypted, not public, with old versions kept for 90 days. While Terraform changes something, it holds a lock file, `<key>.tflock`, in the same bucket, so two people cannot work at once. If a run was cut off and the lock stayed, first make sure that nobody is working, then run `terraform force-unlock <ID>` with the ID from the error message.

State and plan files can hold secrets. Never commit them or attach them to an issue.
