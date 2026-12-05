variable "aws_region" {
  description = "AWS region for deploying YAMLFoundry resources"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Deployment stage name"
  type        = string
  default     = "localstack-dev"
}

variable "localstack_endpoint" {
  description = "LocalStack gateway URL for zero-cost local AWS emulation"
  type        = string
  default     = "http://localhost:4566"
}