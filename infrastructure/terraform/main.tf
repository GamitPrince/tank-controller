terraform {
  required_version = "~> 1.11" # the first with S3's own state lock

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.8"
    }
  }

  backend "s3" {
    # Bucket, key and region are given to terraform init (see ../README.md).
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.aws_region
  # Refuses to run with the login of another account, for example test instead of prod.
  allowed_account_ids = [var.aws_account_id]

  default_tags {
    tags = {
      Environment = var.environment
      Project     = "tank-ai"
      CostCenter  = var.cost_center
      ManagedBy   = "Terraform"
    }
  }
}
