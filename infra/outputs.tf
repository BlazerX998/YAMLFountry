output "api_gateway_endpoint" {
  description = "HTTP endpoint for the ingress API Gateway"
  value       = aws_apigatewayv2_api.source_1.api_endpoint
}

output "redis_cluster_id" {
  description = "Provisioned ElastiCache Redis cluster identifier"
  value       = aws_elasticache_cluster.cache_1.cluster_id
}

output "ecs_cluster_arn" {
  description = "ARN of the worker ECS cluster"
  value       = aws_ecs_cluster.worker_1.arn
}

output "sink_bucket_name" {
  description = "S3 bucket name for completed pipeline sink jobs"
  value       = aws_s3_bucket.sink_1.bucket
}

output "dlq_queue_url" {
  description = "SQS Dead Letter Queue URL for overflow/rejected traffic"
  value       = aws_sqs_queue.dlq_1.url
}