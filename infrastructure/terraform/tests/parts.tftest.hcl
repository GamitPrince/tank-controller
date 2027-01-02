# The safes, logs and roles of the five parts (S-200). # No AWS account and no login, the provider is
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

  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}

run "the_safes_are_empty" {
  assert {
    condition = { for name, safe in aws_secretsmanager_secret.database : name => safe.name } == {
      database-app   = "tank-ai-database-app-test"
      database-owner = "tank-ai-database-owner-test"
    }
    error_message = "There are other safes than the two in S-196."
  }

  # A value that Terraform makes or reads would be in the plan and in the state.
  assert {
    condition = alltrue([for name in fileset(path.module, "*.tf") : length(regexall(
      "aws_secretsmanager_secret_version|aws_secretsmanager_random_password|secret_string|random_password",
      file("${path.module}/${name}")
    )) == 0])
    error_message = "Terraform knows what is in a safe. Only the tech lead types the values."
  }
}

run "one_log_for_each_part" {
  assert {
    condition = { for part, log in aws_cloudwatch_log_group.backend : part => [log.name, log.retention_in_days] } == {
      for part in ["web-api", "consumer", "audit-copy", "trim", "database-step"] :
      part => ["/ecs/tank-ai-${part}-test", 14]
    }
    error_message = "The logs in test differ from S-196."
  }
}

run "the_logs_are_kept_longer_in_live" {
  command = plan

  variables {
    environment = "prod"
  }

  assert {
    condition     = [for log in aws_cloudwatch_log_group.backend : log.retention_in_days] == [90, 90, 90, 90, 90]
    error_message = "The logs in live differ from S-196."
  }
}

run "what_aws_needs_to_start_each_part" {
  assert {
    condition = { for part, policy in aws_iam_role_policy.start :
      part => [policy.role, jsondecode(policy.policy).Statement]
      } == { for part, safes in {
        web-api       = ["database-app"]
        consumer      = ["database-app"]
        audit-copy    = ["database-app"]
        trim          = ["database-owner"]
        database-step = ["database-app", "database-owner"]
        } : part => [aws_iam_role.start[part].id, [
          {
            Effect   = "Allow"
            Action   = ["secretsmanager:GetSecretValue"]
            Resource = [for safe in safes : aws_secretsmanager_secret.database[safe].arn]
          },
          {
            Effect   = "Allow"
            Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
            Resource = ["${aws_cloudwatch_log_group.backend[part].arn}:*"]
          },
    ]] }
    error_message = "A part opens another safe, or writes another log, than in the table of S-196."
  }
}

run "what_each_program_may_do" {
  # The web API, the trim and the database step have no role, so no rights in AWS at all.
  assert {
    condition = { for part, policy in aws_iam_role_policy.program :
      part => [policy.role, jsondecode(policy.policy).Statement]
      } == {
      consumer = [aws_iam_role.program["consumer"].id, [
        {
          Effect   = "Allow"
          Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage"]
          Resource = [aws_sqs_queue.ingest.arn]
        },
        {
          Effect = "Allow"
          Action = ["s3:PutObject"]
          Resource = [
            "${aws_s3_bucket.write_once["archive"].arn}/raw/*",
            "${aws_s3_bucket.write_once["archive"].arn}/refused/*",
          ]
        },
      ]]
      audit-copy = [aws_iam_role.program["audit-copy"].id, [{
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject"]
        Resource = ["${aws_s3_bucket.write_once["audit"].arn}/audit-*"]
        }, {
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = [aws_s3_bucket.write_once["audit"].arn]
      }]]
    }
    error_message = "A program may do more or less than in the table of S-196."
  }
}

run "nobody_else_gets_these_rights" {
  assert {
    condition = alltrue([
      for role in concat(values(aws_iam_role.start), values(aws_iam_role.program)) :
      jsondecode(role.assume_role_policy).Statement == [{
        Effect    = "Allow"
        Principal = { Service = "ecs-tasks.amazonaws.com" }
        Action    = "sts:AssumeRole"
        Condition = {
          StringEquals = { "aws:SourceAccount" = "123456789012" }
          ArnLike      = { "aws:SourceArn" = "arn:aws:ecs:ap-south-1:123456789012:*" }
        }
      }]
    ])
    error_message = "Others than our own containers may use a role."
  }

  # Everything that gives a right. A new line here needs a test of its exact rights.
  assert {
    condition = toset([
      for found in flatten([for name in fileset(path.module, "*.tf") : [
        for match in regexall("resource \"(aws_iam_\\w+|aws_\\w+_policy)\" \"(\\w+)\"", file("${path.module}/${name}")) : join(" ", match)
      ]]) : found
      ]) == toset([
      "aws_iam_role iot_sqs_role", "aws_iam_role_policy iot_sqs_policy",
      "aws_iam_role device_registration", "aws_iam_role_policy_attachment device_registration",
      "aws_iam_role pre_token", "aws_iam_role_policy pre_token",
      "aws_iam_role start", "aws_iam_role_policy start",
      "aws_iam_role program", "aws_iam_role_policy program",
      "aws_iam_role scheduler", "aws_iam_role_policy scheduler",
      "aws_iot_policy device", "aws_s3_bucket_policy write_once",
      "aws_s3_bucket_policy dashboard", "aws_cloudfront_response_headers_policy dashboard", # the headers (S-211)
    ])
    error_message = "A role or a policy was added or removed."
  }
}
