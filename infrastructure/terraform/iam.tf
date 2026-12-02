# IAM role for IoT Core to publish records to SQS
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
            "iot:RootCA" = aws_iot_ca_certificate.root.arn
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
          aws_sqs_queue.ingest_dlq.arn
        ]
      }
    ]
  })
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

# Self-signed root CA for IoT Core (note: in production, use AWS-managed CA or your own)
resource "aws_iot_ca_certificate" "root" {
  certificate_pem = file("${path.module}/certs/root-ca.pem")
  active          = true

  lifecycle {
    ignore_changes = [certificate_pem]
  }

  depends_on = [null_resource.ensure_certs_exist]
}

# Local provisioner to check for required certificates
resource "null_resource" "ensure_certs_exist" {
  provisioner "local-exec" {
    command = <<-EOT
      if [ ! -f "${path.module}/certs/root-ca.pem" ]; then
        echo "ERROR: ${path.module}/certs/root-ca.pem not found"
        echo "Please run: infrastructure/bootstrap-state.sh to generate root CA"
        exit 1
      fi
    EOT
  }
}
