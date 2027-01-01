# The dashboard's page (S-208). No AWS account and no login, the provider is mocked. "apply"
# only fills in made-up values for what AWS would answer.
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

  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:targetgroup/x/1" }
  }

  override_resource {
    target = aws_s3_bucket.dashboard
    values = { id = "page", arn = "arn:aws:s3:::page", bucket_regional_domain_name = "page.s3.ap-south-1.amazonaws.com" }
  }

  override_resource {
    target = aws_cloudfront_distribution.dashboard
    values = { arn = "arn:aws:cloudfront::123456789012:distribution/OURS", domain_name = "ours.cloudfront.net" }
  }

  override_resource {
    target = aws_cloudfront_origin_access_control.dashboard
    values = { id = "signed" }
  }

  override_resource {
    target = aws_cloudfront_function.dashboard["page"]
    values = { arn = "arn:aws:cloudfront::123456789012:function/page" }
  }

  override_resource {
    target = aws_cloudfront_function.dashboard["switched_off"]
    values = { arn = "arn:aws:cloudfront::123456789012:function/switched-off" }
  }

  override_resource {
    target = aws_cloudfront_response_headers_policy.dashboard["page"]
    values = { id = "page-headers" }
  }

  override_resource {
    target = aws_cloudfront_response_headers_policy.dashboard["api"]
    values = { id = "api-headers" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}

run "only_our_distribution_reads_the_bucket" {
  assert {
    condition = (
      aws_s3_bucket.dashboard.bucket == "tank-ai-dashboard-test-123456789012" &&
      !aws_s3_bucket.dashboard.force_destroy &&
      aws_s3_bucket_server_side_encryption_configuration.dashboard.bucket == "page" &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.dashboard.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256"
    )
    error_message = "The bucket has another name, is not encrypted with S3's own keys, or Terraform may empty it."
  }

  assert {
    condition = [
      aws_s3_bucket_public_access_block.dashboard.bucket,
      aws_s3_bucket_public_access_block.dashboard.block_public_acls,
      aws_s3_bucket_public_access_block.dashboard.block_public_policy,
      aws_s3_bucket_public_access_block.dashboard.ignore_public_acls,
      aws_s3_bucket_public_access_block.dashboard.restrict_public_buckets,
    ] == ["page", true, true, true, true]
    error_message = "The bucket can become public."
  }

  assert {
    condition = aws_s3_bucket_policy.dashboard.bucket == "page" && jsondecode(aws_s3_bucket_policy.dashboard.policy).Statement == [
      {
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "arn:aws:s3:::page/*"
        Condition = { StringEquals = { "aws:SourceArn" = "arn:aws:cloudfront::123456789012:distribution/OURS" } }
      },
      {
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = ["arn:aws:s3:::page", "arn:aws:s3:::page/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
    ]
    error_message = "Others than our own distribution may read the bucket, or it may do more than read."
  }

  assert {
    condition = [
      aws_cloudfront_origin_access_control.dashboard.origin_access_control_origin_type,
      aws_cloudfront_origin_access_control.dashboard.signing_behavior,
      aws_cloudfront_origin_access_control.dashboard.signing_protocol,
    ] == ["s3", "always", "sigv4"]
    error_message = "CloudFront does not sign its requests, so the bucket refuses them."
  }
}

run "the_way_of_a_request" {
  assert {
    condition = [for origin in aws_cloudfront_distribution.dashboard.origin :
      [origin.origin_id, origin.domain_name, origin.origin_access_control_id]
    ] == [["page", "page.s3.ap-south-1.amazonaws.com", "signed"]]
    error_message = "CloudFront asks somebody else than the bucket, or without a signature."
  }

  assert {
    condition = jsonencode([for way in aws_cloudfront_distribution.dashboard.default_cache_behavior : [
      way.target_origin_id, way.viewer_protocol_policy, sort(way.allowed_methods), way.compress,
      way.cache_policy_id, way.response_headers_policy_id,
      [for function in way.function_association : [function.event_type, function.function_arn]],
      ]]) == jsonencode([[
      "page", "redirect-to-https", ["GET", "HEAD"], true, "658327ea-f89d-4fab-a63d-7e88639e58f6", "page-headers",
      [["viewer-request", "arn:aws:cloudfront::123456789012:function/page"]],
    ]])
    error_message = "The page is reached in another way than S-208 says."
  }

  # The number is AWS's rule "CachingDisabled". Kept in the cache, one customer's answer could reach another.
  assert {
    condition = jsonencode([for way in aws_cloudfront_distribution.dashboard.ordered_cache_behavior : [
      way.path_pattern, way.viewer_protocol_policy, sort(way.allowed_methods), way.cache_policy_id, way.response_headers_policy_id,
      [for function in way.function_association : [function.event_type, function.function_arn]],
      ]]) == jsonencode([[
      "/v1/*", "https-only", ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad", "api-headers",
      [["viewer-request", "arn:aws:cloudfront::123456789012:function/switched-off"]],
    ]])
    error_message = "The API is reached in another way than S-208 says, or its answers are kept."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.dashboard.custom_error_response) == 0
    error_message = "An error page counts for the API too: a refusal would arrive as the start page with 200 OK."
  }

  assert {
    condition = aws_cloudfront_distribution.dashboard.enabled && (
      one(one(aws_cloudfront_distribution.dashboard.restrictions).geo_restriction).restriction_type == "none"
    ) && output.dashboard_address == "https://ours.cloudfront.net"
    error_message = "The page is switched off or closed for some countries, or the output names another address."
  }

  assert {
    condition = { for name, function in aws_cloudfront_function.dashboard : name => [function.name, function.runtime, function.publish, function.code] } == {
      for name, title in { page = "tank-ai-page-test", switched_off = "tank-ai-switched-off-test" } :
      name => [title, "cloudfront-js-2.0", true, file("${path.module}/../cloudfront/${name}.js")]
    }
    error_message = "A function is not the tested file, or is not published."
  }
}

run "the_headers_of_every_answer" {
  assert {
    condition = alltrue([for policy in aws_cloudfront_response_headers_policy.dashboard :
      one(one(policy.security_headers_config).content_security_policy).content_security_policy == join("; ", [
        "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
        "connect-src 'self' https://cognito-idp.ap-south-1.amazonaws.com",
        "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
      ])
    ])
    error_message = "The script rule differs from S-208. Every exception is a way in for a foreign script."
  }

  assert {
    condition = { for name, policy in aws_cloudfront_response_headers_policy.dashboard : name => [
      policy.name,
      one(one(policy.security_headers_config).frame_options).frame_option,
      one(one(policy.security_headers_config).referrer_policy).referrer_policy,
      one(one(policy.security_headers_config).strict_transport_security).access_control_max_age_sec,
      { for item in one(policy.custom_headers_config).items : item.header => item.value },
      ] } == {
      page = ["tank-ai-page-test", "DENY", "no-referrer", 31536000, {
        Permissions-Policy = "camera=(), geolocation=(), microphone=()"
        X-Robots-Tag       = "noindex, nofollow"
      }]
      api = ["tank-ai-api-test", "DENY", "no-referrer", 31536000, {
        Cache-Control = "no-store"
        X-Robots-Tag  = "noindex, nofollow"
      }]
    }
    error_message = "A header differs from S-208, or a browser may keep the API's answers."
  }

  # "override" replaces what the bucket or the web API says
  assert {
    condition = alltrue(flatten([for policy in aws_cloudfront_response_headers_policy.dashboard : [
      one(one(policy.security_headers_config).content_security_policy).override,
      one(one(policy.security_headers_config).content_type_options).override,
      one(one(policy.security_headers_config).frame_options).override,
      one(one(policy.security_headers_config).referrer_policy).override,
      one(one(policy.security_headers_config).strict_transport_security).override,
      [for item in one(policy.custom_headers_config).items : item.override],
    ]]))
    error_message = "A weaker header from behind CloudFront would win."
  }
}

run "the_page_stays_when_the_environment_is_switched_off" {
  command = plan

  variables {
    switched_on = false
  }

  assert {
    condition     = aws_cloudfront_distribution.dashboard.enabled && length(aws_lb.web_api) == 0
    error_message = "The page goes away with the web API."
  }
}

run "there_is_one_aws_provider" {
  command = plan

  # The mock above replaces this one only. A second one would ask the real AWS in every test.
  assert {
    condition = length(flatten([for name in fileset(path.module, "*.tf") :
      regexall("(?m)^\\s*provider\\s+\"aws\"", file("${path.module}/${name}"))
    ])) == 1
    error_message = "A second AWS provider: give the resource a region of its own instead."
  }
}
