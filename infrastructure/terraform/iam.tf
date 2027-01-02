# The role of the topic rule: it may only send to the ingest and the error queue
resource "aws_iam_role" "iot_sqs_role" {
  name = "tank-ai-iot-sqs-role-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "iot.amazonaws.com"
        }
        Action = "sts:AssumeRole"
        Condition = {
          StringEquals = {
            "aws:SourceAccount" = var.aws_account_id
          }
          ArnLike = {
            "aws:SourceArn" = "${local.iot_arn}:rule/${local.rule_name}"
          }
        }
      }
    ]
  })
}

resource "aws_iam_role_policy" "iot_sqs_policy" {
  name = "tank-ai-iot-sqs-policy-${var.environment}"
  role = aws_iam_role.iot_sqs_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "sqs:SendMessage"
        ]
        Resource = [
          aws_sqs_queue.ingest.arn,
          aws_sqs_queue.rule_errors.arn
        ]
      }
    ]
  })
}

# The role that IoT Core uses to register a device at its first connection
resource "aws_iam_role" "device_registration" {
  name = "tank-ai-device-registration-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "iot.amazonaws.com"
        }
        Action = "sts:AssumeRole"
        Condition = {
          StringEquals = {
            "aws:SourceAccount" = var.aws_account_id
          }
          ArnLike = {
            "aws:SourceArn" = "${local.iot_arn}:provisioningtemplate/${local.registration_template_name}"
          }
        }
      }
    ]
  })
}

# AWS asks for this managed policy for the registration
resource "aws_iam_role_policy_attachment" "device_registration" {
  role       = aws_iam_role.device_registration.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSIoTThingsRegistration"
}

# The five parts of the backend (S-196, S-200). Each has two kinds of rights, kept apart:
# what AWS needs to start its container, and what the program in it may do.
locals {
  # Which safes are opened to start a part. Also the list of the parts.
  safes = {
    web-api       = ["database-app"]
    consumer      = ["database-app"]
    audit-copy    = ["database-app"]
    trim          = ["database-owner"]
    database-step = ["database-app", "database-owner"]
  }

  # What a program may do in AWS. The parts that are not here get no role, so no rights at all.
  # Objects can be added, and not deleted or unlocked. Only the audit copy reads, its own objects.
  program_rights = {
    consumer = [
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
          "${aws_s3_bucket.write_once["archive"].arn}/refused/*"
        ]
      }
    ]
    audit-copy = [
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject"] # read back and compared (S-215)
        Resource = ["${aws_s3_bucket.write_once["audit"].arn}/audit-*"]
      },
      {
        # Without this S3 answers "access denied" instead of "no such object". The bucket
        # holds audit copies only.
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = [aws_s3_bucket.write_once["audit"].arn]
      }
    ]
  }

  # Only containers of our own account
  container_trust = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "ecs-tasks.amazonaws.com" }
        Action    = "sts:AssumeRole"
        Condition = {
          StringEquals = { "aws:SourceAccount" = var.aws_account_id }
          ArnLike      = { "aws:SourceArn" = "arn:aws:ecs:${var.aws_region}:${var.aws_account_id}:*" }
        }
      }
    ]
  })
}

# ECS's "execution role": opens the safes and writes the log. The program cannot use it.
resource "aws_iam_role" "start" {
  for_each = local.safes

  name               = "tank-ai-${each.key}-start-${var.environment}"
  assume_role_policy = local.container_trust
}

resource "aws_iam_role_policy" "start" {
  for_each = local.safes

  name = "tank-ai-${each.key}-start-${var.environment}"
  role = aws_iam_role.start[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = [for safe in each.value : aws_secretsmanager_secret.database[safe].arn]
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = ["${aws_cloudwatch_log_group.backend[each.key].arn}:*"]
      }
    ]
  })
}

# ECS's "task role": the program's own
resource "aws_iam_role" "program" {
  for_each = local.program_rights

  name               = "tank-ai-${each.key}-${var.environment}"
  assume_role_policy = local.container_trust
}

resource "aws_iam_role_policy" "program" {
  for_each = local.program_rights

  name = "tank-ai-${each.key}-${var.environment}"
  role = aws_iam_role.program[each.key].id

  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = each.value
  })
}
