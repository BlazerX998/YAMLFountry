# Optional Infrastructure-as-Code Blueprint for YAMLFoundry
# Only used if deploying the pipeline topology to AWS or LocalStack.

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region                      = var.aws_region
  access_key                  = "test"
  secret_key                  = "test"
  s3_use_path_style           = true
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true

  endpoints {
    apigateway   = var.localstack_endpoint
    apigatewayv2 = var.localstack_endpoint
    elasticache  = var.localstack_endpoint
    sqs          = var.localstack_endpoint
    s3           = var.localstack_endpoint
    ecs          = var.localstack_endpoint
  }
}

# Ingress (source-1)
resource "aws_apigatewayv2_api" "source_1" {
  name          = "yamlfoundry-api-gateway"
  protocol_type = "HTTP"
}

# Cache Layer (cache-1)
resource "aws_elasticache_cluster" "cache_1" {
  cluster_id           = "yamlfoundry-redis-cache"
  engine               = "redis"
  node_type            = "cache.t4g.micro"
  num_cache_nodes      = 1
  parameter_group_name = "default.redis7"
}

# Compute Worker (worker-1)
resource "aws_ecs_cluster" "worker_1" {
  name = "yamlfoundry-build-runner"
}

# Deployment Sink (sink-1)
resource "aws_s3_bucket" "sink_1" {
  bucket = "yamlfoundry-prod-deploy-sink"
}

# Overflow Dead Letter Queue (dlq-1)
resource "aws_sqs_queue" "dlq_1" {
  name                      = "yamlfoundry-overflow-dlq"
  message_retention_seconds = 86400
}