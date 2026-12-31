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

# Backend ECS task role (future use; not used in Phase 1)
resource "aws_iam_role" "backend_ecs_task_role" {
  name = "tank-ai-backend-ecs-task-role-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "ecs-tasks.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy" "backend_ecs_task_policy" {
  name = "tank-ai-backend-ecs-task-policy-${var.environment}"
  role = aws_iam_role.backend_ecs_task_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
          "sqs:ChangeMessageVisibility"
        ]
        Resource = [
          aws_sqs_queue.ingest.arn
        ]
      },
      {
        # Adds objects, and cannot read, delete or unlock them
        Effect = "Allow"
        Action = [
          "s3:PutObject"
        ]
        Resource = [
          "${aws_s3_bucket.write_once["archive"].arn}/raw/*",
          "${aws_s3_bucket.write_once["archive"].arn}/refused/*",
          "${aws_s3_bucket.write_once["audit"].arn}/audit-*"
        ]
      },
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents"
        ]
        Resource = "arn:aws:logs:${var.aws_region}:${var.aws_account_id}:log-group:/ecs/tank-ai-backend-${var.environment}:*"
      }
    ]
  })
}
