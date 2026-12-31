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
}

variable "aws_account_id" {
  description = "The 12-digit ID of this environment's own AWS account"
  type        = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "The AWS account ID must have 12 digits."
  }
}

variable "cost_center" {
  description = "Cost center tag for resource billing"
  type        = string
  default     = "tank-ai"
}
