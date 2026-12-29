# S3 bucket setup for the audit copy (S-117)

Manual steps to create the S3 bucket with Object Lock that the daily audit copy writes to. Object Lock must be enabled **when the bucket is created** and cannot be added to an existing bucket.

ADR-0008 decision 4: the audit trail is an append-only table plus a daily write-once S3 copy with Object Lock (Compliance mode, 365-day retention).

> **Nothing here has been run.** There is no production AWS environment for Tank-AI yet, and none may be created until gates 2 and 3 of ADR-0007 pass (the free IoT Core test with the FRDM, and the Tiger Cloud setup, sizing and cost review; state in ADR-0007, amendments of 28 Dec 2026). These commands are for the tech lead to run by hand at that point; agents never open cloud accounts or run them (AGENTS.md section 11). The bucket name, region and account below are the intended values, not existing resources.
>
> This file lived at `.github/workflows/audit-bucket-setup.yml` until S-144. It was never a workflow — it held only comments, so GitHub started it on every push to `develop` and failed each time. It is documentation and now lives here.

## 1. Set environment variables

```bash
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export BUCKET_NAME=tank-ai-audit-${ACCOUNT_ID}
export REGION=ap-southeast-2
```

## 2. Create the bucket with Object Lock enabled

Must be done at creation time:

```bash
aws s3api create-bucket \
  --bucket "${BUCKET_NAME}" \
  --region "${REGION}" \
  --create-bucket-configuration LocationConstraint="${REGION}" \
  --object-lock-enabled-for-bucket
```

## 3. Set the default Object Lock retention

Compliance mode, 365 days:

```bash
aws s3api put-object-lock-configuration \
  --bucket "${BUCKET_NAME}" \
  --object-lock-configuration \
    'Rules=[{DefaultRetention={Mode=COMPLIANCE,Days=365}}]'
```

## 4. Enable versioning

Required for Object Lock:

```bash
aws s3api put-bucket-versioning \
  --bucket "${BUCKET_NAME}" \
  --versioning-configuration Status=Enabled
```

## 5. Verify

```bash
aws s3api get-bucket-object-lock-configuration --bucket "${BUCKET_NAME}"
aws s3api get-bucket-versioning --bucket "${BUCKET_NAME}"
```

## 6. Block public access

Recommended:

```bash
aws s3api put-public-access-block \
  --bucket "${BUCKET_NAME}" \
  --public-access-block-configuration \
    "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"
```

## 7. Enable encryption

Recommended:

```bash
aws s3api put-bucket-encryption \
  --bucket "${BUCKET_NAME}" \
  --server-side-encryption-configuration \
    '{
      "Rules": [{
        "ApplyServerSideEncryptionByDefault": {
          "SSEAlgorithm": "AES256"
        }
      }]
    }'
```

## 8. Test the copy

Run the backend with the audit copy enabled:

- `TANKAPI_AUDIT_COPY_ENABLED=true`
- `TANKAPI_AUDIT_COPY_S3_BUCKET` set to the bucket name
- `TANKAPI_AUDIT_COPY_S3_REGION=ap-southeast-2`

The backend then copies the previous day's entries once a day at the scheduled hour (`TANKAPI_AUDIT_COPY_SCHEDULE_HOUR`, 2 AM UTC by default). See `backend/env.example`.

## Note on Compliance mode

Objects written in Compliance mode cannot be deleted or overwritten by anyone, including the account root, until the retention period expires (365 days). That is what satisfies ADR-0008 decision 4, and it also means a mistaken write cannot be cleaned up — check the bucket name and the date range before enabling the copy against a real bucket.
