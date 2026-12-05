import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function startAwsPoller(broadcast) {
  if (process.env.AWS_ENABLED !== "true") {
    console.log("[AWS] Disabled (set AWS_ENABLED=true in bridge/.env to enable)");
    return;
  }

  let CloudWatchClient, GetMetricStatisticsCommand;
  try {
    ({ CloudWatchClient, GetMetricStatisticsCommand } = await import("@aws-sdk/client-cloudwatch"));
  } catch {
    console.warn("[AWS] Optional SDK missing. Run: cd bridge; npm install @aws-sdk/client-cloudwatch");
    return;
  }

  const clientConfig = { region: process.env.AWS_REGION || "us-east-1" };
  if (process.env.AWS_ENDPOINT_URL) {
    clientConfig.endpoint = process.env.AWS_ENDPOINT_URL;
  }

  const cw = new CloudWatchClient(clientConfig);
  const apiName = process.env.AWS_API_GATEWAY_NAME || "yamlforge-api";
  const intervalMs = Number(process.env.AWS_POLL_INTERVAL_MS || 5000);

  console.log(`[AWS] Polling CloudWatch metrics for "${apiName}" every ${intervalMs}ms`);

  setInterval(async () => {
    try {
      const endTime = new Date();
      const startTime = new Date(endTime.getTime() - 60 * 1000);

      const res = await cw.send(
        new GetMetricStatisticsCommand({
          Namespace: "AWS/ApiGateway",
          MetricName: "Count",
          Dimensions: [{ Name: "ApiName", Value: apiName }],
          StartTime: startTime,
          EndTime: endTime,
          Period: 60,
          Statistics: ["Sum"],
        })
      );

      const latest = res.Datapoints?.[res.Datapoints.length - 1];
      const reqCount = Math.round(latest?.Sum || 0);

      if (reqCount > 0) {
        const scaledCrates = Math.min(40, Math.max(1, Math.ceil(reqCount / 5)));
        broadcast({ type: "INJECT_LOAD", amount: scaledCrates });
      }
    } catch (err) {
      console.warn("[AWS] CloudWatch poll skipped:", err.message);
    }
  }, intervalMs);
}

export function exportAwsTerraform(pipeline, useLocalStack = true) {
  const region = process.env.AWS_REGION || "us-east-1";

  const lines = [
    `terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

provider "aws" {
  region = "${region}"${
      useLocalStack
        ? `
  access_key                  = "test"
  secret_key                  = "test"
  s3_use_path_style           = true
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  endpoints {
    apigateway   = "http://localhost:4566"
    apigatewayv2 = "http://localhost:4566"
    elasticache  = "http://localhost:4566"
    sqs          = "http://localhost:4566"
    s3           = "http://localhost:4566"
    ecs          = "http://localhost:4566"
  }`
        : ""
    }
}\n`,
  ];

  for (const node of pipeline?.nodes || []) {
    const safeId = node.id.replace(/[^a-zA-Z0-9_]/g, "_");
    const kebabId = safeId.replace(/_/g, "-").toLowerCase();

    if (node.type === "source") {
      lines.push(`resource "aws_apigatewayv2_api" "${safeId}" {
  name          = "${node.label}"
  protocol_type = "HTTP"
}\n`);
    } else if (node.type === "cache") {
      lines.push(`# Cache Node: ${node.label} (Target Hit Rate: ${node.hitRate ?? 0.5})
resource "aws_elasticache_cluster" "${safeId}" {
  cluster_id           = "${kebabId}"
  engine               = "redis"
  node_type            = "cache.t4g.micro"
  num_cache_nodes      = 1
  parameter_group_name = "default.redis7"
}\n`);
    } else if (node.type === "worker") {
      lines.push(`# Worker Node: ${node.label} (Capacity: ${node.capacity}, Autoscale Max: ${node.autoscale?.max || 1})
resource "aws_ecs_cluster" "${safeId}" {
  name = "${kebabId}-cluster"
}\n`);
    } else if (node.type === "dlq") {
      lines.push(`resource "aws_sqs_queue" "${safeId}" {
  name                      = "${kebabId}-dlq"
  message_retention_seconds = 86400
}\n`);
    } else if (node.type === "sink") {
      lines.push(`resource "aws_s3_bucket" "${safeId}" {
  bucket = "yamlforge-${kebabId}-sink"
}\n`);
    }
  }

  const outDir = path.join(__dirname, "..", "infra");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "main.tf");
  fs.writeFileSync(outPath, lines.join("\n"), "utf8");
  return outPath;
}