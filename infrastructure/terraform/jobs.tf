# The daily jobs (S-196, S-205). The scheduler repeats a start that failed, for up to a day,
# and not a job that failed: both jobs make up for a missed day the next time.

locals {
  # UTC, so 7:30 and 8:30 in the morning in India
  daily_jobs = {
    audit-copy = "cron(0 2 * * ? *)"
    trim       = "cron(0 3 * * ? *)"
  }
}

resource "aws_scheduler_schedule" "daily" {
  for_each = { for part, time in local.daily_jobs : part => time if var.switched_on }

  name                         = "tank-ai-${each.key}-${var.environment}"
  schedule_expression          = each.value
  schedule_expression_timezone = "UTC"
  state                        = var.paused ? "DISABLED" : "ENABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_ecs_cluster.backend.arn
    role_arn = aws_iam_role.scheduler.arn

    ecs_parameters {
      task_definition_arn    = aws_ecs_task_definition.part[each.key].arn
      launch_type            = "FARGATE"
      enable_execute_command = false

      network_configuration {
        subnets          = [for subnet in aws_subnet.containers : subnet.id]
        security_groups  = [aws_security_group.backend["workers"].id]
        assign_public_ip = true # for the way out only, see network.tf
      }
    }
  }
}

# The scheduler may start these two jobs in our cluster and hand over their roles, no others
resource "aws_iam_role" "scheduler" {
  name = "tank-ai-scheduler-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "scheduler.amazonaws.com" }
        Action    = "sts:AssumeRole"
        Condition = {
          StringEquals = { "aws:SourceAccount" = var.aws_account_id }
          # AWS wants the group here, not the single schedule
          ArnLike = {
            "aws:SourceArn" = "arn:aws:scheduler:${var.aws_region}:${var.aws_account_id}:schedule-group/default"
          }
        }
      }
    ]
  })
}

resource "aws_iam_role_policy" "scheduler" {
  name = "tank-ai-scheduler-${var.environment}"
  role = aws_iam_role.scheduler.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = ["ecs:RunTask"]
        Resource  = [for part in keys(local.daily_jobs) : aws_ecs_task_definition.part[part].arn]
        Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.backend.arn } }
      },
      {
        Effect = "Allow"
        Action = ["iam:PassRole"]
        Resource = concat(
          [for part in keys(local.daily_jobs) : aws_iam_role.start[part].arn],
          [for part in keys(local.daily_jobs) : aws_iam_role.program[part].arn if contains(keys(local.program_rights), part)]
        )
        Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } }
      }
    ]
  })
}
