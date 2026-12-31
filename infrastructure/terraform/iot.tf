# From the device to the queue (S-191, S-193). Data goes one way: a device publishes its
# records, and nothing in here lets anybody send it a message.

locals {
  iot_arn                    = "arn:aws:iot:${var.aws_region}:${var.aws_account_id}"
  rule_name                  = "tank_records_to_sqs_${var.environment}"
  registration_template_name = "tank-ai-devices-${var.environment}"

  # The device ID. IoT Core fills it in from the certificate that our CA signed.
  device_id = "$${iot:Certificate.Subject.CommonName}"
}

# One policy for all devices: connect under the own ID, publish on the own topic (ADR-0005)
resource "aws_iot_policy" "device" {
  name = "tank-ai-device-${var.environment}"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "iot:Connect"
        Resource = "${local.iot_arn}:client/${local.device_id}"
      },
      {
        Effect   = "Allow"
        Action   = "iot:Publish"
        Resource = "${local.iot_arn}:topic/tank/${local.device_id}/records"
      }
    ]
  })
}

# What happens at a device's first connection: a thing with the device ID as its name, the
# policy above, and an active certificate
resource "aws_iot_provisioning_template" "devices" {
  name                  = local.registration_template_name
  description           = "Registers a device of our CA at its first connection"
  type                  = "JITP"
  enabled               = true
  provisioning_role_arn = aws_iam_role.device_registration.arn

  template_body = jsonencode({
    Parameters = {
      "AWS::IoT::Certificate::CommonName" = { Type = "String" }
      "AWS::IoT::Certificate::Id"         = { Type = "String" }
    }
    Resources = {
      thing = {
        Type = "AWS::IoT::Thing"
        Properties = {
          ThingName = { Ref = "AWS::IoT::Certificate::CommonName" }
        }
        # A device with a renewed certificate has its thing already
        OverrideSettings = {
          AttributePayload = "DO_NOTHING"
          ThingTypeName    = "DO_NOTHING"
          ThingGroups      = "DO_NOTHING"
        }
      }
      certificate = {
        Type = "AWS::IoT::Certificate"
        Properties = {
          CertificateId = { Ref = "AWS::IoT::Certificate::Id" }
          Status        = "ACTIVE"
        }
      }
      policy = {
        Type = "AWS::IoT::Policy"
        Properties = {
          PolicyName = aws_iot_policy.device.name
        }
      }
    }
  })
}

# Our own CA (ADR-0005). SNI_ONLY needs no proof with the CA key, so the key stays offline.
resource "aws_iot_ca_certificate" "devices" {
  ca_certificate_pem      = var.device_ca_certificate
  certificate_mode        = "SNI_ONLY"
  active                  = true
  allow_auto_registration = true

  registration_config {
    template_name = aws_iot_provisioning_template.devices.name
  }

  # IoT Core confirms a message even when no rule takes it, and the device then forgets it.
  # So no device may get in before the way to the queue is complete.
  depends_on = [
    aws_iam_role_policy_attachment.device_registration,
    aws_iot_topic_rule.records,
  ]
}

resource "aws_iot_topic_rule" "records" {
  name        = local.rule_name
  description = "Device records to the ingest queue, as JSON with the topic and the payload"
  enabled     = true
  sql         = "SELECT topic() AS topic, encode(*, 'base64') AS payload FROM 'tank/+/records'"
  sql_version = "2016-03-23"

  sqs {
    queue_url  = aws_sqs_queue.ingest.url
    role_arn   = aws_iam_role.iot_sqs_role.arn
    use_base64 = false
  }

  error_action {
    sqs {
      queue_url  = aws_sqs_queue.rule_errors.url
      role_arn   = aws_iam_role.iot_sqs_role.arn
      use_base64 = false
    }
  }

  depends_on = [aws_iam_role_policy.iot_sqs_policy]
}
