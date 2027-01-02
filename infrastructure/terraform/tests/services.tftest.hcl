# What runs, when, and the switch (S-205). No AWS account and no login, the
# provider is mocked. "apply" only fills in made-up values for what AWS would answer.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/another" }
  }

  mock_resource "aws_cognito_user_pool" {
    defaults = {
      id       = "ap-south-1_pool1"
      arn      = "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
      endpoint = "cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:ap-south-1:123456789012:function:trigger" }
  }

  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:loadbalancer/app/x/1" }
  }

  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:targetgroup/x/1" }
  }

  mock_resource "aws_ecs_cluster" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:cluster/x" }
  }

  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/another:1" }
  }

  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }

  # One address each, where a test has to tell them apart
  override_resource {
    target = aws_ecs_task_definition.part["audit-copy"]
    values = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/audit-copy:1" }
  }

  override_resource {
    target = aws_ecs_task_definition.part["trim"]
    values = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/trim:1" }
  }

  override_resource {
    target = aws_iam_role.start["audit-copy"]
    values = { arn = "arn:aws:iam::123456789012:role/audit-copy-start" }
  }

  override_resource {
    target = aws_iam_role.start["trim"]
    values = { arn = "arn:aws:iam::123456789012:role/trim-start" }
  }

  override_resource {
    target = aws_iam_role.program["audit-copy"]
    values = { arn = "arn:aws:iam::123456789012:role/audit-copy" }
  }

  override_resource {
    target = aws_iam_role.scheduler
    values = { arn = "arn:aws:iam::123456789012:role/scheduler" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  switched_on           = true
}

run "the_services_in_test" {
  assert {
    condition = { for part, service in aws_ecs_service.part : part => [
      service.task_definition, service.cluster, service.launch_type, service.desired_count
      ] } == { for part in ["web-api", "consumer"] : part => [
      aws_ecs_task_definition.part[part].arn, aws_ecs_cluster.backend.arn, "FARGATE", 1
    ] }
    error_message = "There are other services than one web API and one consumer."
  }

  assert {
    condition = jsonencode({ for part, service in aws_ecs_service.part : part => [
      service.enable_execute_command, one(service.network_configuration).assign_public_ip,
      one(service.network_configuration).subnets, one(service.network_configuration).security_groups,
      [for target in service.load_balancer : [target.target_group_arn, target.container_name, target.container_port]]
      ] }) == jsonencode({ for part, group in { web-api = "web-api", consumer = "workers" } : part => [
      false, true, toset([for subnet in aws_subnet.containers : subnet.id]),
      toset([aws_security_group.backend[group].id]),
      [for port in [8000] : [aws_lb_target_group.web_api.arn, part, port] if part == "web-api"]
    ] })
    error_message = "A container can be entered, has no way out, or is in another group or behind another load balancer."
  }

  # Without these a broken new version would go on and on, and "apply" would not say so.
  assert {
    condition = alltrue([for service in aws_ecs_service.part :
      service.wait_for_steady_state && one(service.deployment_circuit_breaker).enable && one(service.deployment_circuit_breaker).rollback
    ]) && aws_ecs_service.part["web-api"].health_check_grace_period_seconds == 120
    error_message = "AWS does not go back to the old version, or nobody is told."
  }
}

run "the_containers_in_live_stay_below_the_database_limit" {
  command = plan

  variables {
    environment = "prod"
  }

  # S-198 counts 4 web containers with 3 connections each and 2 consumers with one. Never two
  # running consumers, or alarms can be lost (S-196, decision 3).
  assert {
    condition = { for part, service in aws_ecs_service.part : part => [
      service.desired_count, service.deployment_minimum_healthy_percent, service.deployment_maximum_percent,
      service.availability_zone_rebalancing
      ] } == {
      web-api  = [2, 100, 200, "ENABLED"]
      consumer = [1, 0, 100, "DISABLED"]
    }
    error_message = "More containers than S-198 allows, or the web API is away during an update."
  }

  assert {
    condition     = aws_lb_target_group.web_api.deregistration_delay == "30"
    error_message = "Old web containers keep their database connections for longer."
  }
}

run "the_daily_jobs" {
  assert {
    condition = { for part, schedule in aws_scheduler_schedule.daily : part => [
      schedule.schedule_expression, schedule.schedule_expression_timezone, schedule.state,
      one(schedule.flexible_time_window).mode,
      one(schedule.target).arn, one(schedule.target).role_arn,
      one(one(schedule.target).ecs_parameters).task_definition_arn,
      one(one(schedule.target).ecs_parameters).launch_type,
      one(one(schedule.target).ecs_parameters).enable_execute_command,
      one(one(one(schedule.target).ecs_parameters).network_configuration).subnets,
      one(one(one(schedule.target).ecs_parameters).network_configuration).security_groups,
      one(one(one(schedule.target).ecs_parameters).network_configuration).assign_public_ip,
      ] } == { for part, time in { audit-copy = "cron(0 2 * * ? *)", trim = "cron(0 3 * * ? *)" } : part => [
      time, "UTC", "ENABLED", "OFF",
      aws_ecs_cluster.backend.arn, aws_iam_role.scheduler.arn,
      "arn:aws:ecs:ap-south-1:123456789012:task-definition/${part}:1", "FARGATE", false,
      toset([for subnet in aws_subnet.containers : subnet.id]),
      toset([aws_security_group.backend["workers"].id]), true
    ] }
    error_message = "The daily jobs differ from S-196."
  }

  assert {
    condition = jsondecode(aws_iam_role_policy.scheduler.policy).Statement == [
      {
        Effect = "Allow"
        Action = ["ecs:RunTask"]
        Resource = [
          "arn:aws:ecs:ap-south-1:123456789012:task-definition/audit-copy:1",
          "arn:aws:ecs:ap-south-1:123456789012:task-definition/trim:1",
        ]
        Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.backend.arn } }
      },
      {
        Effect = "Allow"
        Action = ["iam:PassRole"]
        Resource = [
          "arn:aws:iam::123456789012:role/audit-copy-start",
          "arn:aws:iam::123456789012:role/trim-start",
          "arn:aws:iam::123456789012:role/audit-copy",
        ]
        Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } }
      },
    ] && aws_iam_role_policy.scheduler.role == aws_iam_role.scheduler.id
    error_message = "The scheduler may start or hand over more or less than the two daily jobs need."
  }

  assert {
    condition = jsondecode(aws_iam_role.scheduler.assume_role_policy).Statement == [{
      Effect    = "Allow"
      Principal = { Service = "scheduler.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        StringEquals = { "aws:SourceAccount" = "123456789012" }
        ArnLike      = { "aws:SourceArn" = "arn:aws:scheduler:ap-south-1:123456789012:schedule-group/default" }
      }
    }]
    error_message = "Others than our own schedules may use the scheduler's role."
  }
}

run "paused_for_the_database_step" {
  variables {
    paused = true
  }

  assert {
    condition = (
      { for part, service in aws_ecs_service.part : part => service.desired_count } == { web-api = 0, consumer = 0 } &&
      [for schedule in aws_scheduler_schedule.daily : schedule.state] == ["DISABLED", "DISABLED"] &&
      length(aws_lb.web_api) == 1
    )
    error_message = "Something still uses the database, or the load balancer is gone."
  }
}

run "switched_off_nothing_costs_by_the_hour" {
  variables {
    switched_on = false
  }

  assert {
    condition = [
      length(aws_ecs_service.part), length(aws_scheduler_schedule.daily), length(aws_lb.web_api), length(aws_lb_listener.web_api)
    ] == [0, 0, 0, 0]
    error_message = "A container, a schedule or the load balancer is left."
  }

  # What stays, so that switching on again only adds what was removed
  assert {
    condition = [
      length(aws_ecs_task_definition.part), length(aws_s3_bucket.write_once), length(aws_secretsmanager_secret.database),
      length(aws_cloudwatch_log_group.backend), length(aws_cognito_user_group.roles), length(aws_subnet.containers)
    ] == [5, 2, 2, 5, 4, 2]
    error_message = "The switch removes something that has to stay."
  }

  # Everything else in these files is free while nobody uses it, or costs cents. A new kind of
  # resource needs a look at its price, and the switch if it costs by the hour.
  assert {
    condition = length(setsubtract(
      toset(flatten([for name in fileset(path.module, "*.tf") :
        regexall("(?m)^resource \"(\\w+)\"", file("${path.module}/${name}"))
      ])),
      [
        "aws_ecs_service", "aws_scheduler_schedule", "aws_lb", "aws_lb_listener",
        "aws_cloudfront_distribution", "aws_cloudfront_function", "aws_cloudfront_origin_access_control", "aws_cloudfront_response_headers_policy",
        "aws_cloudwatch_log_group", "aws_cognito_user_group", "aws_cognito_user_pool", "aws_cognito_user_pool_client",
        "aws_default_security_group", "aws_ecs_cluster", "aws_ecs_task_definition",
        "aws_iam_role", "aws_iam_role_policy", "aws_iam_role_policy_attachment", "aws_internet_gateway",
        "aws_iot_ca_certificate", "aws_iot_policy", "aws_iot_provisioning_template", "aws_iot_topic_rule",
        "aws_lambda_function", "aws_lambda_permission", "aws_lb_target_group", "aws_route", "aws_route_table",
        "aws_route_table_association", "aws_s3_bucket", "aws_s3_bucket_object_lock_configuration",
        "aws_s3_bucket_policy", "aws_s3_bucket_public_access_block", "aws_s3_bucket_server_side_encryption_configuration",
        "aws_secretsmanager_secret", "aws_security_group", "aws_sqs_queue", "aws_subnet", "aws_vpc",
        "aws_vpc_endpoint", "aws_vpc_security_group_egress_rule", "aws_vpc_security_group_ingress_rule",
      ]
    )) == 0
    error_message = "A new kind of resource: does it cost by the hour?"
  }
}

run "on_again_in_the_same_place" {
  assert {
    condition = (
      length(aws_ecs_service.part) == 2 && length(aws_scheduler_schedule.daily) == 2 && length(aws_lb_listener.web_api) == 1 &&
      output.database_step_command == run.paused_for_the_database_step.database_step_command &&
      output.sqs_ingest_queue_url == run.paused_for_the_database_step.sqs_ingest_queue_url
    )
    error_message = "Switching on again does not bring everything back, or the network or the queue is a new one."
  }
}

run "off_is_the_default" {
  command = plan

  variables {
    switched_on = null
    paused      = null
  }

  assert {
    condition     = length(aws_ecs_service.part) == 0 && length(aws_lb.web_api) == 0
    error_message = "Containers would start before the safes are filled."
  }
}
