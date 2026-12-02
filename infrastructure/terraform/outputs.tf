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

output "iot_sqs_role_arn" {
  description = "ARN of the IoT Core to SQS service role"
  value       = aws_iam_role.iot_sqs_role.arn
}

output "backend_ecs_task_role_arn" {
  description = "ARN of the backend ECS task role (future use)"
  value       = aws_iam_role.backend_ecs_task_role.arn
}

output "terraform_state_bucket" {
  description = "S3 bucket storing Terraform remote state"
  value       = aws_s3_bucket.terraform_state.id
}

output "terraform_lock_table" {
  description = "DynamoDB table storing Terraform state locks"
  value       = aws_dynamodb_table.terraform_lock.name
}
