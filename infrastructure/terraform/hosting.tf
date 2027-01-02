# The dashboard's page (S-208): a private bucket, and CloudFront in front of it. All of it is
# free while nobody uses it, so it also stays when the environment is switched off.
#
# What CloudFront wants in North Virginia gets a "region" of its own. Never add a second AWS
# provider for it: a test that does not replace that one too would ask the real AWS.

locals {
  # Which scripts may run, and where the page may connect to: only to us and to the login.
  # Every exception here is a way in for a foreign script (S-204).
  content_security_policy = join("; ", [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "connect-src 'self' https://cognito-idp.${var.aws_region}.amazonaws.com",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ])

  # AWS's own rules, with the numbers from its documentation. "keep" holds a file as long as
  # its Cache-Control header says, "never" holds nothing.
  cache_rules = {
    keep  = "658327ea-f89d-4fab-a63d-7e88639e58f6" # Managed-CachingOptimized
    never = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" # Managed-CachingDisabled
  }

  # Headers that CloudFront's settings have no field for
  extra_headers = {
    page = {
      Permissions-Policy = "camera=(), geolocation=(), microphone=()"
      X-Robots-Tag       = "noindex, nofollow"
    }
    api = {
      Cache-Control = "no-store"
      X-Robots-Tag  = "noindex, nofollow"
    }
  }
}

resource "aws_s3_bucket" "dashboard" {
  bucket        = "tank-ai-dashboard-${var.environment}-${var.aws_account_id}"
  force_destroy = false
}

resource "aws_s3_bucket_public_access_block" "dashboard" {
  bucket                  = aws_s3_bucket.dashboard.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "dashboard" {
  bucket = aws_s3_bucket.dashboard.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # S3's own keys
    }
  }
}

# Our own distribution may read a file, over an encrypted connection, and may not list them.
# So S3 answers 403 for a missing file.
resource "aws_s3_bucket_policy" "dashboard" {
  bucket = aws_s3_bucket.dashboard.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.dashboard.arn}/*"
        Condition = { StringEquals = { "aws:SourceArn" = aws_cloudfront_distribution.dashboard.arn } }
      },
      {
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.dashboard.arn, "${aws_s3_bucket.dashboard.arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      }
    ]
  })

  # S3 refuses two changes of one bucket's access at the same time
  depends_on = [aws_s3_bucket_public_access_block.dashboard]
}

resource "aws_cloudfront_origin_access_control" "dashboard" {
  name                              = "tank-ai-dashboard-${var.environment}"
  description                       = "Signs CloudFront's requests to the dashboard's bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "dashboard" {
  for_each = {
    page         = "The start page for the addresses inside the app"
    switched_off = "503 for the API while there is no web API"
  }

  name    = "tank-ai-${replace(each.key, "_", "-")}-${var.environment}"
  comment = each.value
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/../cloudfront/${each.key}.js")
}

resource "aws_cloudfront_response_headers_policy" "dashboard" {
  for_each = local.extra_headers

  name = "tank-ai-${each.key}-${var.environment}"

  security_headers_config {
    content_security_policy {
      content_security_policy = local.content_security_policy
      override                = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
    strict_transport_security {
      access_control_max_age_sec = 31536000 # a year
      override                   = true
    }
  }

  custom_headers_config {
    dynamic "items" {
      for_each = each.value
      content {
        header   = items.key
        value    = items.value
        override = true
      }
    }
  }
}

# NEVER add a custom_error_response: it counts for the whole address, and would turn the API's
# "you may not see this" into the start page with "200 OK".
resource "aws_cloudfront_distribution" "dashboard" {
  comment         = "Tank-AI dashboard, ${var.environment}"
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_200" # with India

  origin {
    origin_id                = "page"
    domain_name              = aws_s3_bucket.dashboard.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.dashboard.id
  }

  default_cache_behavior {
    target_origin_id           = "page"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.cache_rules.keep
    response_headers_policy_id = aws_cloudfront_response_headers_policy.dashboard["page"].id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.dashboard["page"].arn
    }
  }

  # TODO(S-208): step 3 sends these to the web API. Until then the function answers, and the
  # bucket, which CloudFront wants to have named here, is never asked.
  ordered_cache_behavior {
    path_pattern               = "/v1/*"
    target_origin_id           = "page"
    viewer_protocol_policy     = "https-only" # no detour for a token that came unencrypted
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = local.cache_rules.never
    response_headers_policy_id = aws_cloudfront_response_headers_policy.dashboard["api"].id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.dashboard["switched_off"].arn
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # TODO(S-208): step 2 brings our own address and certificate. With CloudFront's own name,
  # old encryption (TLS 1.0) cannot be turned off.
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
