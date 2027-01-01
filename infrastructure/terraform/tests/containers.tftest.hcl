# What each of the five containers is and gets (S-202). No AWS account and no login, the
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

  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/another:1" }
  }

  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }

  # One address each, where a test has to tell them apart
  override_resource {
    target = aws_ecs_task_definition.part["database-step"]
    values = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/database-step:1" }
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
    target = aws_iam_role.program["consumer"]
    values = { arn = "arn:aws:iam::123456789012:role/consumer" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}

run "one_image_with_five_start_commands" {
  assert {
    condition = jsonencode({ for part, task in aws_ecs_task_definition.part : part => [
      for container in jsondecode(task.container_definitions) : [
        container.command, container.image, container.user, container.portMappings[*].containerPort
      ]
      ] }) == jsonencode({ for part, command in {
      web-api       = jsondecode(regex("CMD (\\[.*\\])", file("${path.module}/../../backend/Dockerfile"))[0])
      consumer      = ["python", "-m", "tankapi.consumer"]
      audit-copy    = ["python", "-m", "tankapi.audit_copy"]
      trim          = ["python", "-m", "tankapi.trim"]
      database-step = ["python", "-m", "tankapi.migrate"]
      } : part => [[command, var.backend_image, "appuser", [for port in [8000] : port if part == "web-api"]]]
    })
    error_message = "A part starts something else, from another image, as another user, or with an open port."
  }

  assert {
    condition = (
      alltrue([for file in ["consumer", "audit_copy", "trim", "migrate"] :
        strcontains(file("${path.module}/../../backend/tankapi/${file}.py"), "if __name__ == \"__main__\":")
      ]) &&
      strcontains(file("${path.module}/../../backend/Dockerfile"), "useradd --uid 1000 --no-create-home appuser") &&
      strcontains(file("${path.module}/../../backend/Dockerfile"), "ENV PGSSLMODE=verify-full")
    )
    error_message = "The image has no such start command or user, or does not check the database's certificate."
  }

  assert {
    condition = alltrue([for part, task in aws_ecs_task_definition.part :
      [task.cpu, task.memory, task.network_mode, task.requires_compatibilities, task.skip_destroy] ==
      ["256", "512", "awsvpc", toset(["FARGATE"]), true]
    ])
    error_message = "A container has another size than in S-196, or an old version is not kept to go back to."
  }
}

run "each_part_gets_the_settings_its_code_asks_for" {
  # A new setting in the code needs a place here: in containers.tf, or among the ones left out,
  # which have a default or are for a developer's PC.
  assert {
    condition = jsonencode({ for part, task in aws_ecs_task_definition.part :
      part => sort(jsondecode(task.container_definitions)[0].environment[*].name)
      }) == jsonencode({ for part, files in {
        web-api = setsubtract(
          fileset("${path.module}/../../backend/tankapi", "*.py"),
          ["consumer.py", "raw_archive.py", "audit_copy.py", "trim.py", "migrate.py"]
        )
        consumer      = ["consumer.py", "raw_archive.py", "session.py"]
        audit-copy    = ["audit_copy.py", "session.py"]
        trim          = ["trim.py"]
        database-step = []
        } : part => setsubtract(
        toset(flatten([for name in files :
          regexall("\"(TANKAPI_[A-Z0-9_]+)\"", file("${path.module}/../../backend/tankapi/${name}"))
        ])),
        [
          "TANKAPI_AUTH_JWKS_FILE", "TANKAPI_RAW_ARCHIVE_DIR", "TANKAPI_RAW_ARCHIVE_S3_REGION",
          "TANKAPI_STALE_ALLOWANCE_S", "TANKAPI_STALE_AGE_FACTOR", "TANKAPI_CLOCK_AHEAD_S",
          "TANKAPI_TRIM_READINGS_DAYS",
        ]
      )
    })
    error_message = "A part gets more or fewer settings than its code reads."
  }

  assert {
    condition = { for part, task in aws_ecs_task_definition.part : part => {
      for setting in jsondecode(task.container_definitions)[0].environment : setting.name => setting.value
      } } == {
      web-api = {
        TANKAPI_DATABASE_URL   = "postgresql+psycopg:///"
        TANKAPI_AUTH_ISSUER    = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1"
        TANKAPI_AUTH_JWKS_URL  = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1/.well-known/jwks.json"
        TANKAPI_AUTH_CLIENT_ID = aws_cognito_user_pool_client.spa.id
      }
      consumer = {
        TANKAPI_DATABASE_URL          = "postgresql+psycopg:///"
        TANKAPI_SQS_QUEUE_URL         = aws_sqs_queue.ingest.url
        TANKAPI_SQS_REGION            = "ap-south-1"
        TANKAPI_RAW_ARCHIVE_S3_BUCKET = "tank-ai-archive-test-123456789012"
      }
      audit-copy = {
        TANKAPI_DATABASE_URL         = "postgresql+psycopg:///"
        TANKAPI_AUDIT_COPY_S3_BUCKET = "tank-ai-audit-test-123456789012"
        TANKAPI_AUDIT_COPY_S3_REGION = "ap-south-1"
      }
      trim          = { TANKAPI_TRIM_DATABASE_URL = "postgresql+psycopg:///" }
      database-step = {}
    }
    error_message = "A setting has another value, or a part gets one that it does not need."
  }
}

run "the_database_login_comes_from_the_right_safe" {
  # Only the place of a value, never the value
  assert {
    condition = { for part, task in aws_ecs_task_definition.part : part => {
      for secret in jsondecode(task.container_definitions)[0].secrets : secret.name => secret.valueFrom
      } } == { for part, login in {
      web-api       = "database-app"
      consumer      = "database-app"
      audit-copy    = "database-app"
      trim          = "database-owner"
      database-step = "database-owner"
      } : part => merge(
      {
        PGHOST     = "${aws_secretsmanager_secret.database[login].arn}:host::"
        PGPORT     = "${aws_secretsmanager_secret.database[login].arn}:port::"
        PGDATABASE = "${aws_secretsmanager_secret.database[login].arn}:database::"
        PGUSER     = "${aws_secretsmanager_secret.database[login].arn}:user::"
        PGPASSWORD = "${aws_secretsmanager_secret.database[login].arn}:password::"
      },
      part != "database-step" ? {} : {
        TANKAPI_APP_PASSWORD = "${aws_secretsmanager_secret.database["database-app"].arn}:password::"
      }
      )
    }
    error_message = "A part logs in to the database as somebody else, or a value is not taken from a safe."
  }

  # The database step stops if one of these is missing
  assert {
    condition = regex("REQUIRED = \\((.*)\\)", file("${path.module}/../../backend/tankapi/migrate.py"))[0] == (
      "\"PGHOST\", \"PGPORT\", \"PGDATABASE\", \"PGUSER\", ENV_APP_PASSWORD"
    )
    error_message = "The database step asks for other settings."
  }
}

run "each_part_has_its_own_roles_and_log" {
  assert {
    condition = jsonencode({ for part, task in aws_ecs_task_definition.part :
      part => [task.execution_role_arn, task.task_role_arn]
      }) == jsonencode({
      web-api       = [aws_iam_role.start["web-api"].arn, null]
      consumer      = [aws_iam_role.start["consumer"].arn, "arn:aws:iam::123456789012:role/consumer"]
      audit-copy    = ["arn:aws:iam::123456789012:role/audit-copy-start", "arn:aws:iam::123456789012:role/audit-copy"]
      trim          = ["arn:aws:iam::123456789012:role/trim-start", null]
      database-step = [aws_iam_role.start["database-step"].arn, null]
    })
    error_message = "A part has the rights of another one."
  }

  assert {
    condition = { for part, task in aws_ecs_task_definition.part : part =>
      jsondecode(task.container_definitions)[0].logConfiguration
      } == { for part in ["web-api", "consumer", "audit-copy", "trim", "database-step"] : part => {
        logDriver = "awslogs"
        options = {
          awslogs-group         = "/ecs/tank-ai-${part}-test"
          awslogs-region        = "ap-south-1"
          awslogs-stream-prefix = part
        }
    } }
    error_message = "A part writes into another log."
  }
}

run "the_command_for_the_database_step" {
  assert {
    condition = output.database_step_command == join("", [
      "aws ecs run-task --region ap-south-1 --cluster tank-ai-test --launch-type FARGATE",
      " --task-definition arn:aws:ecs:ap-south-1:123456789012:task-definition/database-step:1",
      " --network-configuration 'awsvpcConfiguration={subnets=[",
      join(",", [for subnet in aws_subnet.containers : subnet.id]),
      "],securityGroups=[${aws_security_group.backend["workers"].id}],assignPublicIp=ENABLED}'",
    ])
    error_message = "The command starts something else, or where it cannot reach the database."
  }
}

run "an_image_with_a_tag_is_refused" {
  command = plan

  variables {
    backend_image = "ghcr.io/gamitprince/tank-controller/backend:1.0.0"
  }

  expect_failures = [var.backend_image]
}
