output "sqs_ingest_queue_url" {
  description = "URL of the main ingest SQS queue"
  value       = aws_sqs_queue.ingest.url
}

output "sqs_ingest_queue_arn" {
  description = "ARN of the main ingest SQS queue"
  value       = aws_sqs_queue.ingest.arn
}

output "sqs_ingest_dlq_url" {
  description = "URL of the ingest dead-letter queue"
  value       = aws_sqs_queue.ingest_dlq.url
}

output "sqs_ingest_dlq_arn" {
  description = "ARN of the ingest dead-letter queue"
  value       = aws_sqs_queue.ingest_dlq.arn
}

output "sqs_rule_errors_queue_url" {
  description = "URL of the queue with the messages that the topic rule could not deliver"
  value       = aws_sqs_queue.rule_errors.url
}

output "iot_sqs_role_arn" {
  description = "ARN of the IoT Core to SQS service role"
  value       = aws_iam_role.iot_sqs_role.arn
}

output "archive_bucket" {
  description = "Name of the bucket with the raw archive"
  value       = aws_s3_bucket.write_once["archive"].bucket
}

output "audit_bucket" {
  description = "Name of the bucket with the daily audit copy"
  value       = aws_s3_bucket.write_once["audit"].bucket
}

output "backend_login_settings" {
  description = "What the backend needs to check a login token, under the names it reads"
  value = {
    TANKAPI_AUTH_ISSUER    = "https://${aws_cognito_user_pool.users.endpoint}"
    TANKAPI_AUTH_JWKS_URL  = "https://${aws_cognito_user_pool.users.endpoint}/.well-known/jwks.json"
    TANKAPI_AUTH_CLIENT_ID = aws_cognito_user_pool_client.spa.id
  }
}

output "database_safes" {
  description = "Names of the two safes whose values the tech lead types in (see ../README.md)"
  value       = [for safe in aws_secretsmanager_secret.database : safe.name]
}
