variable "environment" {
  description = "Environment: test or prod"
  type        = string
  validation {
    condition     = contains(["test", "prod"], var.environment)
    error_message = "Environment must be 'test' or 'prod'."
  }
}

variable "aws_region" {
  description = "AWS region for resources"
  type        = string
  default     = "ap-southeast-2"
}

variable "aws_account_id" {
  description = "AWS account ID (required for OIDC and cross-account access)"
  type        = string
}

variable "terraform_state_bucket" {
  description = "S3 bucket name for Terraform remote state"
  type        = string
}

variable "terraform_lock_table" {
  description = "DynamoDB table name for Terraform state lock"
  type        = string
}

variable "cost_center" {
  description = "Cost center tag for resource billing"
  type        = string
  default     = "tank-ai"
}

variable "device_id_placeholder" {
  description = "Placeholder device ID for IoT Core rule testing (not used in production)"
  type        = string
  default     = ""
}
