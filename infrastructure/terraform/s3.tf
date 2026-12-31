# The raw archive and the daily audit copy (S-191, S-194), both write-once. After 90 days the
# archive is the only copy of the per-second readings. Nothing expires in either bucket.

locals {
  # How long S3 refuses to delete an object. Nobody at all can delete one in COMPLIANCE mode;
  # in GOVERNANCE mode it takes a right of its own that no role here has.
  buckets = {
    archive = { mode = "GOVERNANCE", days = var.environment == "prod" ? 3650 : 1 }
    audit   = { mode = "COMPLIANCE", days = var.environment == "prod" ? 365 : 1 }
  }
}

resource "aws_s3_bucket" "write_once" {
  for_each = local.buckets

  bucket              = "tank-ai-${each.key}-${var.environment}-${var.aws_account_id}"
  object_lock_enabled = true # also keeps every version, and can never be turned off
  force_destroy       = false
}

resource "aws_s3_bucket_object_lock_configuration" "write_once" {
  for_each = local.buckets

  bucket = aws_s3_bucket.write_once[each.key].id

  rule {
    default_retention {
      mode = each.value.mode
      days = each.value.days
    }
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "write_once" {
  for_each = local.buckets

  bucket = aws_s3_bucket.write_once[each.key].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # S3's own keys
    }
  }
}

resource "aws_s3_bucket_public_access_block" "write_once" {
  for_each = local.buckets

  bucket                  = aws_s3_bucket.write_once[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Encrypted connections only
resource "aws_s3_bucket_policy" "write_once" {
  for_each = local.buckets

  bucket = aws_s3_bucket.write_once[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource = [
          aws_s3_bucket.write_once[each.key].arn,
          "${aws_s3_bucket.write_once[each.key].arn}/*"
        ]
        Condition = {
          Bool = {
            "aws:SecureTransport" = "false"
          }
        }
      }
    ]
  })

  # S3 refuses two changes of one bucket's access at the same time
  depends_on = [aws_s3_bucket_public_access_block.write_once]
}
