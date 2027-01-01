# terraform test: no AWS account and no login, the provider is mocked.
mock_provider "aws" {}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  switched_on           = true
}

run "the_names_carry_the_environment" {
  command = plan

  assert {
    condition = alltrue([for name in concat([
      aws_sqs_queue.ingest.name,
      aws_sqs_queue.ingest_dlq.name,
      aws_sqs_queue.rule_errors.name,
      aws_iam_role.iot_sqs_role.name,
      aws_iam_role.start["web-api"].name,
      aws_iam_role.program["consumer"].name,
      aws_iam_role.device_registration.name,
      aws_iot_policy.device.name,
      aws_iot_provisioning_template.devices.name,
      replace(aws_iot_topic_rule.records.name, "_", "-"),
      aws_lb.web_api[0].name,
      aws_lb_target_group.web_api.name,
      aws_ecs_cluster.backend.name,
      aws_ecs_task_definition.part["trim"].family,
      aws_ecs_service.part["consumer"].name,
      aws_scheduler_schedule.daily["trim"].name,
      aws_iam_role.scheduler.name,
      ],
      [for group in aws_security_group.backend : group.name],
    ) : endswith(name, "-test")])
    error_message = "A name without the environment."
  }
}

run "only_iot_core_of_our_account_may_use_the_rule_role" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.iot_sqs_role.assume_role_policy).Statement == [{
      Effect    = "Allow"
      Principal = { Service = "iot.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        StringEquals = { "aws:SourceAccount" = "123456789012" }
        ArnLike      = { "aws:SourceArn" = "arn:aws:iot:ap-south-1:123456789012:rule/tank_records_to_sqs_test" }
      }
    }]
    error_message = "The rule's role is open to others, or closed to IoT Core."
  }
}

run "an_unknown_environment_is_refused" {
  command = plan

  variables {
    environment = "staging"
  }

  expect_failures = [var.environment]
}

run "a_wrong_account_id_is_refused" {
  command = plan

  variables {
    aws_account_id = "1234"
  }

  expect_failures = [var.aws_account_id]
}
