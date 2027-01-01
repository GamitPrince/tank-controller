# From the device to the queue (S-193). No AWS account and no login, the provider is mocked.
# "apply" only fills in made-up values for what AWS would answer, such as the queues' ARNs.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/another" }
  }

  mock_resource "aws_cognito_user_pool" {
    defaults = {
      id  = "ap-south-1_pool1"
      arn = "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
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

  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }

  override_resource {
    target = aws_iam_role.iot_sqs_role
    values = { arn = "arn:aws:iam::123456789012:role/rule" }
  }

  override_resource {
    target = aws_iam_role.device_registration
    values = { arn = "arn:aws:iam::123456789012:role/registration" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}

run "a_device_may_only_connect_as_itself_and_publish_its_records" {
  assert {
    condition = jsondecode(aws_iot_policy.device.policy).Statement == [
      {
        Effect   = "Allow"
        Action   = "iot:Connect"
        Resource = "arn:aws:iot:ap-south-1:123456789012:client/$${iot:Certificate.Subject.CommonName}"
      },
      {
        Effect   = "Allow"
        Action   = "iot:Publish"
        Resource = "arn:aws:iot:ap-south-1:123456789012:topic/tank/$${iot:Certificate.Subject.CommonName}/records"
      },
    ]
    error_message = "A device may do more or less than publish its own records."
  }
}

run "a_device_registers_itself_at_its_first_connection" {
  assert {
    condition = (
      aws_iot_ca_certificate.devices.active &&
      aws_iot_ca_certificate.devices.allow_auto_registration &&
      aws_iot_ca_certificate.devices.certificate_mode == "SNI_ONLY" &&
      aws_iot_ca_certificate.devices.registration_config[0].template_name == aws_iot_provisioning_template.devices.name &&
      aws_iot_provisioning_template.devices.type == "JITP" &&
      aws_iot_provisioning_template.devices.provisioning_role_arn == "arn:aws:iam::123456789012:role/registration" &&
      aws_iot_provisioning_template.devices.enabled
    )
    error_message = "The CA does not register devices with the template."
  }

  assert {
    condition = (
      jsondecode(aws_iot_provisioning_template.devices.template_body).Resources.thing.Properties.ThingName.Ref == "AWS::IoT::Certificate::CommonName" &&
      jsondecode(aws_iot_provisioning_template.devices.template_body).Resources.certificate.Properties.Status == "ACTIVE" &&
      jsondecode(aws_iot_provisioning_template.devices.template_body).Resources.policy.Properties == { PolicyName = aws_iot_policy.device.name }
    )
    error_message = "The template gives a device another name, status or policy."
  }

  assert {
    condition = jsondecode(aws_iam_role.device_registration.assume_role_policy).Statement[0].Condition == {
      StringEquals = { "aws:SourceAccount" = "123456789012" }
      ArnLike      = { "aws:SourceArn" = "arn:aws:iot:ap-south-1:123456789012:provisioningtemplate/${aws_iot_provisioning_template.devices.name}" }
    }
    error_message = "The registration role is open to more than our template."
  }
}

run "the_rule_writes_what_the_backend_reads" {
  # backend/tests/test_consumer.py feeds the body of the same example to the consumer.
  assert {
    condition     = aws_iot_topic_rule.records.sql == jsondecode(file("${path.module}/../../backend/tests/fixtures/topic-rule-message.json")).sql
    error_message = "The rule's text and the backend's example differ."
  }

  assert {
    condition = (
      aws_iot_topic_rule.records.enabled &&
      one(aws_iot_topic_rule.records.sqs).queue_url == aws_sqs_queue.ingest.url &&
      one(aws_iot_topic_rule.records.sqs).role_arn == "arn:aws:iam::123456789012:role/rule" &&
      !one(aws_iot_topic_rule.records.sqs).use_base64 &&
      one(one(aws_iot_topic_rule.records.error_action).sqs).role_arn == "arn:aws:iam::123456789012:role/rule" &&
      one(one(aws_iot_topic_rule.records.error_action).sqs).queue_url == aws_sqs_queue.rule_errors.url
    )
    error_message = "The rule is off, or sends to another queue."
  }
}

run "the_rule_may_only_send_to_its_two_queues" {
  assert {
    condition = jsondecode(aws_iam_role_policy.iot_sqs_policy.policy).Statement == [{
      Effect   = "Allow"
      Action   = ["sqs:SendMessage"]
      Resource = [aws_sqs_queue.ingest.arn, aws_sqs_queue.rule_errors.arn]
    }]
    error_message = "The rule may do more or less than send to its two queues."
  }
}

run "the_settings_of_the_queues" {
  assert {
    condition = (
      aws_sqs_queue.ingest.visibility_timeout_seconds == 300 &&
      aws_sqs_queue.ingest.message_retention_seconds == 7 * 86400 &&
      jsondecode(aws_sqs_queue.ingest.redrive_policy) == {
        deadLetterTargetArn = aws_sqs_queue.ingest_dlq.arn
        maxReceiveCount     = 5
      }
    )
    error_message = "The ingest queue differs from the table in S-191."
  }

  assert {
    condition = alltrue([
      for queue in [aws_sqs_queue.ingest_dlq, aws_sqs_queue.rule_errors] :
      queue.message_retention_seconds == 14 * 86400
    ])
    error_message = "Failed messages are kept for less than 14 days."
  }

  assert {
    condition = alltrue([
      for queue in [aws_sqs_queue.ingest, aws_sqs_queue.ingest_dlq, aws_sqs_queue.rule_errors] :
      queue.sqs_managed_sse_enabled
    ])
    error_message = "A queue is not encrypted."
  }
}

run "a_private_key_is_refused" {
  command = plan

  variables {
    device_ca_certificate = "-----BEGIN CERTIFICATE-----made up-----BEGIN PRIVATE KEY-----made up"
  }

  expect_failures = [var.device_ca_certificate]
}
