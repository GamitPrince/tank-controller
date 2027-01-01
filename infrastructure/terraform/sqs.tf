# No queue has a policy of its own, so only identities of this account with an explicit right
# can use it: the topic rule's role sends, the consumer's role receives.

# Dead-letter queue for ingest failures
resource "aws_sqs_queue" "ingest_dlq" {
  name                      = "tank-ai-ingest-dlq-${var.environment}"
  message_retention_seconds = 1209600 # 14 days, counted from the first arrival
  sqs_managed_sse_enabled   = true

  tags = {
    Name = "tank-ai-ingest-dlq-${var.environment}"
  }
}

# Main ingest queue
resource "aws_sqs_queue" "ingest" {
  name                       = "tank-ai-ingest-${var.environment}"
  visibility_timeout_seconds = 300    # 5 minutes to process
  message_retention_seconds  = 604800 # 7 days
  max_message_size           = 262144 # 256 KB
  sqs_managed_sse_enabled    = true

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.ingest_dlq.arn
    maxReceiveCount     = 5
  })

  tags = {
    Name = "tank-ai-ingest-${var.environment}"
  }
}

# Messages that the topic rule could not put into the ingest queue, in AWS's error format:
# the topic, the original payload in base64 and the reason. Nothing reads them by itself.
resource "aws_sqs_queue" "rule_errors" {
  name                      = "tank-ai-rule-errors-${var.environment}"
  message_retention_seconds = 1209600 # 14 days
  sqs_managed_sse_enabled   = true

  tags = {
    Name = "tank-ai-rule-errors-${var.environment}"
  }
}
