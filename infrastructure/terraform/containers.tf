# The five parts of the backend as containers (S-196, S-202, S-205), on ECS with Fargate: AWS runs
# them, and there is no server of ours. All use the same image with another start command.
# The web API and the consumer run all the time, jobs.tf starts the daily jobs, and only a
# person starts the database step (see ../README.md).

locals {
  # Empty on purpose: the driver takes the address and the login from the PG settings below,
  # so no address with a password in it exists. The image asks for an encrypted connection
  # with a checked certificate (verify-full).
  database_url = "postgresql+psycopg:///"

  login_settings = {
    TANKAPI_AUTH_ISSUER    = "https://${aws_cognito_user_pool.users.endpoint}"
    TANKAPI_AUTH_JWKS_URL  = "https://${aws_cognito_user_pool.users.endpoint}/.well-known/jwks.json"
    TANKAPI_AUTH_CLIENT_ID = aws_cognito_user_pool_client.spa.id
  }

  # What each part starts, the safe with its database login, and the settings its code asks
  # for. Anyone who can look into our account can read these, so a password never goes here.
  parts = {
    web-api = {
      command  = ["uvicorn", "tankapi.main:app", "--host", "0.0.0.0", "--port", tostring(local.web_api_port)]
      login    = "database-app"
      settings = merge(local.login_settings, { TANKAPI_DATABASE_URL = local.database_url })
    }
    consumer = {
      command = ["python", "-m", "tankapi.consumer"]
      login   = "database-app"
      settings = {
        TANKAPI_DATABASE_URL          = local.database_url
        TANKAPI_SQS_QUEUE_URL         = aws_sqs_queue.ingest.url
        TANKAPI_SQS_REGION            = var.aws_region
        TANKAPI_RAW_ARCHIVE_S3_BUCKET = aws_s3_bucket.write_once["archive"].bucket
      }
    }
    audit-copy = {
      command = ["python", "-m", "tankapi.audit_copy"]
      login   = "database-app"
      settings = {
        TANKAPI_DATABASE_URL         = local.database_url
        TANKAPI_AUDIT_COPY_S3_BUCKET = aws_s3_bucket.write_once["audit"].bucket
        TANKAPI_AUDIT_COPY_S3_REGION = var.aws_region
      }
    }
    trim = {
      command  = ["python", "-m", "tankapi.trim"]
      login    = "database-owner"
      settings = { TANKAPI_TRIM_DATABASE_URL = local.database_url }
    }
    database-step = {
      command  = ["python", "-m", "tankapi.migrate"]
      login    = "database-owner"
      settings = {}
    }
  }

  # The driver's settings, and the field of the safe with the value
  database_login = {
    PGHOST     = "host"
    PGPORT     = "port"
    PGDATABASE = "database"
    PGUSER     = "user"
    PGPASSWORD = "password"
  }

  # While a new version replaces the old one, both count against the 20 database connections
  # of tankapi_app: S-198 allows 4 web containers and 2 consumers. The old consumer stops
  # before the new one starts, because two at once can lose alarms (S-196, decision 3).
  services = {
    web-api  = { containers = var.environment == "prod" ? 2 : 1, minimum = 100, maximum = 200 }
    consumer = { containers = 1, minimum = 0, maximum = 100 }
  }
}

resource "aws_ecs_cluster" "backend" {
  name = "tank-ai-${var.environment}"
}

resource "aws_ecs_task_definition" "part" {
  for_each = local.parts

  family                   = "tank-ai-${each.key}-${var.environment}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256 # a quarter of a processor
  memory                   = 512 # MB
  execution_role_arn       = aws_iam_role.start[each.key].arn
  task_role_arn            = contains(keys(local.program_rights), each.key) ? aws_iam_role.program[each.key].arn : null

  # Old versions stay, free of charge, or AWS could not go back to one
  skip_destroy = true

  container_definitions = jsonencode([{
    name         = each.key
    image        = var.backend_image
    essential    = true
    user         = "appuser" # as in backend/Dockerfile, never root
    command      = each.value.command
    portMappings = each.key == "web-api" ? [{ containerPort = local.web_api_port, protocol = "tcp" }] : []
    environment  = [for name, value in each.value.settings : { name = name, value = value }]

    # Only where to find a value. AWS opens the safe when the container starts.
    secrets = concat(
      [for name, field in local.database_login : {
        name      = name
        valueFrom = "${aws_secretsmanager_secret.database[each.value.login].arn}:${field}::"
      }],
      each.key == "database-step" ? [{
        name      = "TANKAPI_APP_PASSWORD"
        valueFrom = "${aws_secretsmanager_secret.database["database-app"].arn}:password::"
      }] : []
    )

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.backend[each.key].name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = each.key
      }
    }
  }])
}

resource "aws_ecs_service" "part" {
  for_each = { for part, service in local.services : part => service if var.switched_on }

  name                   = "tank-ai-${each.key}-${var.environment}"
  cluster                = aws_ecs_cluster.backend.arn
  task_definition        = aws_ecs_task_definition.part[each.key].arn
  launch_type            = "FARGATE"
  desired_count          = var.paused ? 0 : each.value.containers
  enable_execute_command = false # nobody gets a command line in a container

  deployment_minimum_healthy_percent = each.value.minimum
  deployment_maximum_percent         = each.value.maximum
  # AWS refuses this for a service that may not start the new container first
  availability_zone_rebalancing = each.value.maximum > 100 ? "ENABLED" : "DISABLED"

  # A new version that does not start: AWS goes back to the old one, and "apply" fails
  wait_for_steady_state = true
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = [for subnet in aws_subnet.containers : subnet.id]
    security_groups  = [aws_security_group.backend[each.key == "web-api" ? "web-api" : "workers"].id]
    assign_public_ip = true # for the way out only, see network.tf
  }

  # Time for the web API to start before a failed check counts
  health_check_grace_period_seconds = each.key == "web-api" ? 120 : null
  dynamic "load_balancer" {
    for_each = each.key == "web-api" ? [aws_lb_target_group.web_api.arn] : []
    content {
      target_group_arn = load_balancer.value
      container_name   = each.key
      container_port   = local.web_api_port
    }
  }

  # What a container needs from its first second on, and what goes only after it
  depends_on = [
    aws_iam_role_policy.start,
    aws_iam_role_policy.program,
    aws_lb_listener.web_api,
    aws_route.way_out,
    aws_route_table_association.containers,
    aws_vpc_security_group_egress_rule.way_out,
  ]
}
