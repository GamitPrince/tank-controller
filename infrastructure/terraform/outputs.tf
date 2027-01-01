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
  value       = local.login_settings
}

output "database_safes" {
  description = "Names of the two safes whose values the tech lead types in (see ../README.md)"
  value       = [for safe in aws_secretsmanager_secret.database : safe.name]
}

output "database_step_command" {
  description = "Starts the database step once. Only for the tech lead (see ../README.md)"
  value = join(" ", [
    "aws ecs run-task --region ${var.aws_region} --cluster ${aws_ecs_cluster.backend.name} --launch-type FARGATE",
    "--task-definition ${aws_ecs_task_definition.part["database-step"].arn}",
    "--network-configuration 'awsvpcConfiguration={subnets=[${join(",", [for subnet in aws_subnet.containers : subnet.id])}],securityGroups=[${aws_security_group.backend["workers"].id}],assignPublicIp=ENABLED}'",
  ])
}

output "dashboard_address" {
  description = "Where the dashboard opens"
  value       = "https://${aws_cloudfront_distribution.dashboard.domain_name}"
}

output "dashboard_bucket" {
  description = "Name of the bucket with the dashboard's page"
  value       = aws_s3_bucket.dashboard.bucket
}
