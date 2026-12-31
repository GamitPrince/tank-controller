# Dead-letter queue for ingest failures
resource "aws_sqs_queue" "ingest_dlq" {
  name                      = "tank-ai-ingest-dlq-${var.environment}"
  message_retention_seconds = 1209600 # 14 days

  tags = {
    Name = "tank-ai-ingest-dlq-${var.environment}"
  }
}

# Main ingest queue
resource "aws_sqs_queue" "ingest" {
  name                       = "tank-ai-ingest-${var.environment}"
  visibility_timeout_seconds = 300    # 5 minutes to process
  message_retention_seconds  = 345600 # 4 days
  max_message_size           = 262144 # 256 KB

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.ingest_dlq.arn
    maxReceiveCount     = 3
  })

  tags = {
    Name = "tank-ai-ingest-${var.environment}"
  }
}

# Queue policy: allow IoT Core to send messages
resource "aws_sqs_queue_policy" "ingest" {
  queue_url = aws_sqs_queue.ingest.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "iot.amazonaws.com"
        }
        Action   = "sqs:SendMessage"
        Resource = aws_sqs_queue.ingest.arn
      }
    ]
  })
}
