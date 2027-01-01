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

variable "device_ca_certificate" {
  description = "The certificate (PEM) of our own CA that signs the devices, never its key"
  type        = string
  validation {
    condition = (
      length(regexall("-----BEGIN CERTIFICATE-----", var.device_ca_certificate)) == 1 &&
      !strcontains(var.device_ca_certificate, "PRIVATE KEY")
    )
    error_message = "Give exactly one certificate in PEM form, and never a private key."
  }
}

variable "backend_image" {
  description = "The backend's image, named by its checksum, so that nobody can change what runs by moving a tag"
  type        = string
  validation {
    condition     = can(regex("^ghcr\\.io/gamitprince/tank-controller/backend@sha256:[0-9a-f]{64}$", var.backend_image))
    error_message = "Give our own image with its checksum: ghcr.io/gamitprince/tank-controller/backend@sha256:<64 digits>."
  }
}

variable "switched_on" {
  description = "false leaves no container, load balancer, public address or schedule. Queues, buckets, users and safes stay"
  type        = bool
  default     = false
  nullable    = false
}

variable "paused" {
  description = "true stops the web API, the consumer and the daily jobs while the database step runs"
  type        = bool
  default     = false
  nullable    = false
}

variable "cost_center" {
  description = "Cost center tag for resource billing"
  type        = string
  default     = "tank-ai"
}
