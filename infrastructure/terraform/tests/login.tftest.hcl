# The user login (S-199, S-206). No AWS account and no login, the provider is mocked. "apply" only
# fills in made-up values for what AWS would answer. The function is really packed.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/another" }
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
    target = aws_iam_role.pre_token
    values = { id = "trigger-role", arn = "arn:aws:iam::123456789012:role/trigger" }
  }

  override_resource {
    target = aws_cognito_user_pool.users
    values = {
      id       = "ap-south-1_pool1"
      arn      = "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
      endpoint = "cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1"
    }
  }

  override_resource {
    target = aws_cognito_user_pool_client.spa
    values = { id = "client-1" }
  }

  override_resource {
    target = aws_lambda_function.pre_token
    values = { arn = "arn:aws:lambda:ap-south-1:123456789012:function:trigger" }
  }

  override_resource {
    target = aws_cloudwatch_log_group.pre_token
    values = { arn = "arn:aws:logs:ap-south-1:123456789012:log-group:trigger" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}

run "a_user_cannot_change_the_own_customer" {
  # Without a list, or with an empty one, AWS lets users change every field.
  assert {
    condition     = aws_cognito_user_pool_client.spa.write_attributes == toset(["name"])
    error_message = "Users may change more than their name. With custom:customer_id they could read another customer's data."
  }

  # The list belongs to the app client, so a second client would need the same one.
  assert {
    condition = length(flatten([
      for name in fileset(path.module, "*.tf") :
      regexall("resource \"aws_cognito_user_pool_client\"", file("${path.module}/${name}"))
    ])) == 1
    error_message = "There is another app client. Check which fields it lets users change."
  }
}

run "only_an_administrator_makes_users_who_sign_in_by_email" {
  assert {
    condition = (
      aws_cognito_user_pool.users.name == "tank-ai-users-test" &&
      aws_cognito_user_pool.users.user_pool_tier == "ESSENTIALS" &&
      aws_cognito_user_pool.users.username_attributes == toset(["email"]) &&
      !one(aws_cognito_user_pool.users.username_configuration).case_sensitive &&
      one(aws_cognito_user_pool.users.admin_create_user_config).allow_admin_create_user_only
    )
    error_message = "The pool has another name, plan or sign-in, or users can register themselves."
  }

  assert {
    condition = [for policy in aws_cognito_user_pool.users.password_policy : [
      policy.minimum_length, policy.require_lowercase, policy.require_uppercase, policy.require_numbers
    ]] == [[12, true, true, true]]
    error_message = "The rules for passwords differ from S-199."
  }

  assert {
    condition     = one(one(aws_cognito_user_pool.users.account_recovery_setting).recovery_mechanism).name == "admin_only"
    error_message = "With recovery by email, a new user cannot set up the required second factor."
  }
}

run "the_second_factor_is_voluntary_in_test" {
  assert {
    condition = (
      aws_cognito_user_pool.users.mfa_configuration == "OPTIONAL" &&
      one(aws_cognito_user_pool.users.software_token_mfa_configuration).enabled &&
      aws_cognito_user_pool.users.deletion_protection == "INACTIVE" &&
      aws_cloudwatch_log_group.pre_token.retention_in_days == 14
    )
    error_message = "The test environment differs from S-199."
  }
}

run "the_second_factor_is_required_in_live_and_the_pool_is_protected" {
  variables {
    environment = "prod"
  }

  assert {
    condition = (
      aws_cognito_user_pool.users.mfa_configuration == "ON" &&
      one(aws_cognito_user_pool.users.software_token_mfa_configuration).enabled &&
      aws_cognito_user_pool.users.deletion_protection == "ACTIVE" &&
      aws_cloudwatch_log_group.pre_token.retention_in_days == 90
    )
    error_message = "The live environment differs from S-199."
  }
}

run "the_app_client_has_no_secret_and_short_tokens" {
  assert {
    condition = (
      aws_cognito_user_pool_client.spa.user_pool_id == "ap-south-1_pool1" &&
      !aws_cognito_user_pool_client.spa.generate_secret &&
      aws_cognito_user_pool_client.spa.explicit_auth_flows == toset(["ALLOW_USER_SRP_AUTH"]) &&
      aws_cognito_user_pool_client.spa.prevent_user_existence_errors == "ENABLED" &&
      aws_cognito_user_pool_client.spa.enable_token_revocation
    )
    error_message = "The app client differs from S-199 and S-206. ALLOW_REFRESH_TOKEN_AUTH does not work with rotation."
  }

  assert {
    condition = (
      aws_cognito_user_pool_client.spa.access_token_validity == 1 &&
      aws_cognito_user_pool_client.spa.id_token_validity == 1 &&
      [for units in aws_cognito_user_pool_client.spa.token_validity_units :
        [units.access_token, units.id_token]
      ] == [["hours", "hours"]]
    )
    error_message = "A blocked user's token would work for more than one hour."
  }
}

run "a_login_ends_after_12_hours_and_its_refresh_token_changes" {
  assert {
    condition = (
      aws_cognito_user_pool_client.spa.refresh_token_validity == 12 &&
      [for units in aws_cognito_user_pool_client.spa.token_validity_units : units.refresh_token] == ["hours"]
    )
    error_message = "The refresh token does not end 12 hours after the sign-in."
  }

  assert {
    condition = [for rotation in aws_cognito_user_pool_client.spa.refresh_token_rotation :
      [rotation.feature, tostring(rotation.retry_grace_period_seconds)]
    ] == [["ENABLED", "60"]]
    error_message = "A renewal gives no new refresh token, or the old one works for another time than 60 seconds."
  }
}

run "there_is_time_to_set_up_the_second_factor" {
  assert {
    condition     = aws_cognito_user_pool_client.spa.auth_session_validity == 15
    error_message = "Each step of a sign-in may not take 15 minutes. AWS's default of 3 is too short for a new user."
  }
}

run "the_login_fits_what_the_backend_checks" {
  assert {
    condition = toset([for group in aws_cognito_user_group.roles : "${group.user_pool_id} ${group.name}"]) == toset([
      for role in flatten(regexall("(?m)^    [A-Z]+ = \"([a-z]+)\"$", file("${path.module}/../../backend/tankapi/auth.py"))) :
      "ap-south-1_pool1 ${role}"
    ])
    error_message = "The groups differ from the roles in auth.py."
  }

  assert {
    condition = [for field in aws_cognito_user_pool.users.schema :
      [field.name, field.attribute_data_type, field.mutable, one(field.string_attribute_constraints).max_length]
    ] == [["customer_id", "String", true, "18"]]
    error_message = "The pool has no field for the customer's number, or other fields too."
  }

  assert {
    condition = (
      strcontains(file("${path.module}/../../backend/tankapi/auth.py"), "CUSTOMER_CLAIM = \"${local.customer_field}\"") &&
      contains(aws_cognito_user_pool_client.spa.read_attributes, local.customer_field)
    )
    error_message = "auth.py reads the customer from another field."
  }

  assert {
    condition = output.backend_login_settings == {
      TANKAPI_AUTH_ISSUER    = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1"
      TANKAPI_AUTH_JWKS_URL  = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_pool1/.well-known/jwks.json"
      TANKAPI_AUTH_CLIENT_ID = "client-1"
    }
    error_message = "The backend would check tokens against another pool or app client."
  }

  assert {
    condition = alltrue([for name in keys(output.backend_login_settings) :
      strcontains(file("${path.module}/../../backend/tankapi/auth.py"), "_VARIABLE = \"${name}\"")
    ])
    error_message = "auth.py does not read a setting under this name."
  }
}

run "the_trigger_writes_into_the_access_token" {
  assert {
    condition = [for trigger in one(aws_cognito_user_pool.users.lambda_config).pre_token_generation_config :
      [trigger.lambda_arn, trigger.lambda_version]
    ] == [["arn:aws:lambda:ap-south-1:123456789012:function:trigger", "V2_0"]]
    error_message = "The pool does not call the trigger, or in a version without access tokens."
  }

  assert {
    condition = (
      aws_lambda_function.pre_token.handler == "pre_token_trigger.handler" &&
      aws_lambda_function.pre_token.role == "arn:aws:iam::123456789012:role/trigger" &&
      aws_lambda_function.pre_token.filename == data.archive_file.pre_token.output_path &&
      aws_lambda_function.pre_token.source_code_hash == filebase64sha256(data.archive_file.pre_token.output_path) &&
      basename(data.archive_file.pre_token.source_file) == "pre_token_trigger.py"
    )
    error_message = "The function is not the packed pre_token_trigger.py."
  }
}

run "only_our_pool_may_call_the_trigger" {
  assert {
    condition = (
      aws_lambda_permission.pre_token.function_name == "tank-ai-pre-token-test" &&
      aws_lambda_permission.pre_token.action == "lambda:InvokeFunction" &&
      aws_lambda_permission.pre_token.principal == "cognito-idp.amazonaws.com" &&
      aws_lambda_permission.pre_token.source_arn == "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
    )
    error_message = "Others may call the trigger, or our pool may not."
  }
}

run "the_trigger_may_only_write_its_own_log" {
  assert {
    condition = jsondecode(aws_iam_role_policy.pre_token.policy).Statement == [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "arn:aws:logs:ap-south-1:123456789012:log-group:trigger:*"
    }]
    error_message = "The trigger may do more or less than write its log."
  }

  assert {
    condition = (
      aws_iam_role_policy.pre_token.role == "trigger-role" &&
      aws_cloudwatch_log_group.pre_token.name == "/aws/lambda/${aws_lambda_function.pre_token.function_name}" &&
      !strcontains(file("${path.module}/cognito.tf"), "aws_iam_role_policy_attachment")
    )
    error_message = "The trigger has another log, or more rights from a second policy."
  }

  assert {
    condition = jsondecode(aws_iam_role.pre_token.assume_role_policy).Statement == [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
    error_message = "Others than Lambda may use the trigger's role."
  }
}
