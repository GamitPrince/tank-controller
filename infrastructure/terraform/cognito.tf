# The user login (S-113, S-199): who may sign in, and what the backend finds in the token.
# backend/tankapi/auth.py reads the role from the group, and the customer from the field below.

locals {
  pre_token_name = "tank-ai-pre-token-${var.environment}"
  customer_field = "custom:customer_id"

  # The roles of ADR-0008. A user is in exactly one; the backend refuses two.
  user_groups = {
    operator    = "Operators of a customer"
    maintenance = "Maintenance staff of a customer"
    admin       = "Administrators of a customer"
    service     = "Our own staff, who see every customer"
  }
}

resource "aws_cognito_user_pool" "users" {
  name                     = "tank-ai-users-${var.environment}"
  user_pool_tier           = "ESSENTIALS" # the trigger below needs it
  deletion_protection      = var.environment == "prod" ? "ACTIVE" : "INACTIVE"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  username_configuration {
    case_sensitive = false
  }

  admin_create_user_config {
    allow_admin_create_user_only = true
  }

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  # An authenticator app, the only second factor
  mfa_configuration = var.environment == "prod" ? "ON" : "OPTIONAL"
  software_token_mfa_configuration {
    enabled = true
  }

  # With recovery by email and a required second factor, Cognito refuses a new user whose only
  # contact is that email address. So an administrator resets a forgotten password.
  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }

  # AWS can neither change nor remove a field later. Its name gets the prefix "custom:".
  schema {
    name                = trimprefix(local.customer_field, "custom:")
    attribute_data_type = "String"
    mutable             = true # for an administrator; the app client below keeps users out
    required            = false

    string_attribute_constraints {
      min_length = 1
      max_length = 18 # the longest number that the backend accepts
    }
  }

  lambda_config {
    pre_token_generation_config {
      lambda_arn     = aws_lambda_function.pre_token.arn
      lambda_version = "V2_0" # the first that can write into the access token
    }
  }
}

resource "aws_cognito_user_group" "roles" {
  for_each = local.user_groups

  name         = each.key
  description  = each.value
  user_pool_id = aws_cognito_user_pool.users.id
}

# The dashboard's way in. It runs in the browser, so it has no secret.
resource "aws_cognito_user_pool_client" "spa" {
  name            = "tank-ai-spa-${var.environment}"
  user_pool_id    = aws_cognito_user_pool.users.id
  generate_secret = false

  # Without ALLOW_REFRESH_TOKEN_AUTH: AWS does not allow it together with the rotation below.
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  # NEVER add the customer field, and never leave this list out or empty: without a list, users
  # may change every field, move themselves to another customer and read its data.
  write_attributes = ["name"]
  read_attributes  = ["email", "email_verified", "name", local.customer_field]

  # Minutes for each step of a sign-in. AWS's 3 are too short to set up an authenticator app.
  auth_session_validity = 15

  # The backend does not ask Cognito, so a blocked user's token works until it ends.
  # The refresh token ends the login 12 hours after the sign-in; a renewal does not extend that.
  access_token_validity  = 1
  id_token_validity      = 1
  refresh_token_validity = 12
  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "hours"
  }

  # Each renewal gives a new refresh token. The old one works a little longer, in case the
  # answer got lost.
  refresh_token_rotation {
    feature                    = "ENABLED"
    retry_grace_period_seconds = 60
  }
}

# The trigger: copies the customer field into the access token
data "archive_file" "pre_token" {
  type             = "zip"
  source_file      = "${path.module}/../cognito/pre_token_trigger.py"
  output_path      = "${path.module}/.terraform/pre_token_trigger.zip" # ignored by Git
  output_file_mode = "0644"                                            # the same file on Windows and Linux
}

resource "aws_lambda_function" "pre_token" {
  function_name    = local.pre_token_name
  description      = "Copies the customer's number into the access token"
  role             = aws_iam_role.pre_token.arn
  runtime          = "python3.12" # as the backend's image
  handler          = "pre_token_trigger.handler"
  filename         = data.archive_file.pre_token.output_path
  source_code_hash = data.archive_file.pre_token.output_base64sha256

  depends_on = [aws_cloudwatch_log_group.pre_token, aws_iam_role_policy.pre_token]
}

# Only our user pool may call it
resource "aws_lambda_permission" "pre_token" {
  statement_id  = "user-pool"
  function_name = aws_lambda_function.pre_token.function_name
  action        = "lambda:InvokeFunction"
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.users.arn
}

resource "aws_cloudwatch_log_group" "pre_token" {
  name              = "/aws/lambda/${local.pre_token_name}"
  retention_in_days = var.environment == "prod" ? 90 : 14
}

resource "aws_iam_role" "pre_token" {
  name = "${local.pre_token_name}-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
      }
    ]
  })
}

# Its own log and nothing else
resource "aws_iam_role_policy" "pre_token" {
  name = "${local.pre_token_name}-log"
  role = aws_iam_role.pre_token.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.pre_token.arn}:*"
      }
    ]
  })
}
