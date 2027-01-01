# One log for each part of the backend (S-200). The login trigger's log is in cognito.tf.
resource "aws_cloudwatch_log_group" "backend" {
  for_each = local.safes

  name              = "/ecs/tank-ai-${each.key}-${var.environment}"
  retention_in_days = var.environment == "prod" ? 90 : 14
}
