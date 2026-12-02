terraform {
  required_version = ">= 1.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  backend "s3" {
    # Backend config provided via -backend-config flags in terraform init
    # Prevents secrets in source code
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Environment = var.environment
      Project     = "tank-ai"
      CostCenter  = var.cost_center
      ManagedBy   = "Terraform"
    }
  }
}
