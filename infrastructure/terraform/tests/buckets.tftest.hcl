# The raw archive and the audit copy (S-194). No AWS account and no login, the provider is
# mocked. "apply" only fills in made-up values for what AWS would answer.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/another" }
  }

  mock_resource "aws_cognito_user_pool" {
    defaults = {
      id  = "ap-south-1_pool1"
      arn = "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:ap-south-1:123456789012:function:trigger" }
  }

  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:loadbalancer/app/x/1" }
  }

  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:targetgroup/x/1" }
  }

  override_resource {
    target = aws_s3_bucket.write_once["archive"]
    values = { id = "archive", arn = "arn:aws:s3:::archive" }
  }

  override_resource {
    target = aws_s3_bucket.write_once["audit"]
    values = { id = "audit", arn = "arn:aws:s3:::audit" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
}

run "the_locks_of_the_live_environment" {
  variables {
    environment = "prod"
  }

  assert {
    condition = { for name, lock in aws_s3_bucket_object_lock_configuration.write_once :
      name => "${lock.bucket} ${one(lock.rule[0].default_retention).mode} ${one(lock.rule[0].default_retention).days}"
      } == {
      archive = "archive GOVERNANCE 3650"
      audit   = "audit COMPLIANCE 365"
    }
    error_message = "A lock differs from the table in S-194."
  }
}

run "the_locks_of_the_test_environment_end_after_a_day" {
  assert {
    condition = { for name, lock in aws_s3_bucket_object_lock_configuration.write_once :
      name => "${lock.bucket} ${one(lock.rule[0].default_retention).mode} ${one(lock.rule[0].default_retention).days}"
      } == {
      archive = "archive GOVERNANCE 1"
      audit   = "audit COMPLIANCE 1"
    }
    error_message = "A lock differs from the table in S-194."
  }
}

run "the_buckets_are_write_once_private_and_encrypted" {
  assert {
    condition = { for name, bucket in aws_s3_bucket.write_once : name => bucket.bucket } == {
      archive = "tank-ai-archive-test-123456789012"
      audit   = "tank-ai-audit-test-123456789012"
    }
    error_message = "A bucket has another name."
  }

  assert {
    condition = alltrue([
      for bucket in aws_s3_bucket.write_once : bucket.object_lock_enabled && !bucket.force_destroy
    ])
    error_message = "A bucket has no lock, or Terraform may empty it."
  }

  assert {
    condition = alltrue([
      for name in fileset(path.module, "*.tf") :
      !strcontains(file("${path.module}/${name}"), "aws_s3_bucket_lifecycle_configuration")
    ])
    error_message = "A rule may let objects expire."
  }

  assert {
    condition = { for name, access in aws_s3_bucket_public_access_block.write_once : name => [
      access.bucket, access.block_public_acls, access.block_public_policy,
      access.ignore_public_acls, access.restrict_public_buckets
      ] } == {
      archive = ["archive", true, true, true, true]
      audit   = ["audit", true, true, true, true]
    }
    error_message = "A bucket can become public."
  }

  assert {
    condition = { for name, encryption in aws_s3_bucket_server_side_encryption_configuration.write_once :
      name => [encryption.bucket, one(one(encryption.rule).apply_server_side_encryption_by_default).sse_algorithm]
      } == {
      archive = ["archive", "AES256"]
      audit   = ["audit", "AES256"]
    }
    error_message = "A bucket is not encrypted with S3's own keys."
  }

  assert {
    condition = { for name, policy in aws_s3_bucket_policy.write_once :
      name => [policy.bucket, jsondecode(policy.policy).Statement]
      } == { for name in ["archive", "audit"] : name => [name, [{
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = ["arn:aws:s3:::${name}", "arn:aws:s3:::${name}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]] }
    error_message = "A bucket accepts unencrypted connections, or lets somebody else in."
  }
}

run "the_backend_may_only_add_objects" {
  assert {
    condition = [
      for statement in jsondecode(aws_iam_role_policy.backend_ecs_task_policy.policy).Statement :
      statement if strcontains(jsonencode(statement), "s3:")
      ] == [{
        Effect = "Allow"
        Action = ["s3:PutObject"]
        Resource = [
          "arn:aws:s3:::archive/raw/*",
          "arn:aws:s3:::archive/refused/*",
          "arn:aws:s3:::audit/audit-*",
        ]
    }]
    error_message = "The backend may do more or less than add objects to the two buckets."
  }

  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.backend_ecs_task_policy.policy).Statement :
      !contains(flatten([statement.Action]), "*")
    ])
    error_message = "The backend may do everything."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.iot_sqs_policy.policy, "s3:")
    error_message = "The topic rule may use a bucket. Only the backend writes the archive."
  }
}
