import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";
import chokidar from "chokidar";
import { WebSocketServer } from "ws";
import { startAwsPoller, exportAwsTerraform } from "./awsConnector.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const YAML_PATH = path.resolve(__dirname, "../pipeline.yaml");
const GIT_HEAD_PATH = path.resolve(__dirname, "../.git/HEAD");
const PORT = 8080;

// Load optional bridge/.env variables
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (match && !line.trim().startsWith("#")) {
      process.env[match[1]] = (match[2] || "").trim();
    }
  });
}

const wss = new WebSocketServer({ host: "0.0.0.0", port: PORT });
let currentPipeline = { nodes: [], edges: [] };
let ignoreNextFileEvent = false;
const historyStack = [];
const MAX_HISTORY = 15;

wss.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[Bridge] Port ${PORT} is already in use by another running process.`);
    process.exit(1);
  }
  throw err;
});

function broadcast(payload, excludeClient = null) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client !== excludeClient && client.readyState === 1) {
      client.send(data);
    }
  }
}

function loadYaml() {
  try {
    const raw = fs.readFileSync(YAML_PATH, "utf8");
    const parsed = yaml.load(raw);
    if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
      currentPipeline = parsed;
      historyStack.push(JSON.stringify(parsed));
      if (historyStack.length > MAX_HISTORY) historyStack.shift();
      return true;
    }
  } catch (err) {
    console.error("[YAML Parse Error]:", err.message);
    broadcast({ type: "YAML_ERROR", error: err.message });
  }
  return false;
}

// Start optional CloudWatch poller (exits quietly if AWS_ENABLED !== "true")
startAwsPoller(broadcast);

// Optional HTTP API for AWS SNS/CloudWatch webhooks & Terraform export
const awsHttpServer = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    const parsed = body ? JSON.parse(body) : {};

    if (req.method === "POST" && req.url === "/webhook/aws") {
      const chaosType = parsed.chaosType || "DDOS";
      broadcast({ type: "CHAOS_EVENT", chaosType });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, triggered: chaosType }));
      return;
    }

    if (req.method === "POST" && req.url === "/aws/export-terraform") {
      const useLocalStack = parsed.useLocalStack !== false;
      const outPath = exportAwsTerraform(currentPipeline, useLocalStack);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, file: outPath }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });
});

awsHttpServer.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.warn("[AWS] Port 8081 is in use; optional HTTP API skipped (WS bridge on 8080 remains active).");
  } else {
    throw err;
  }
});

awsHttpServer.listen(8081, () => {
  console.log("Optional AWS Bridge API listening on http://localhost:8081");
});

// Initial load
loadYaml();

// Watch pipeline.yaml for VS Code saves
chokidar.watch(YAML_PATH, { awaitWriteFinish: { stabilityThreshold: 100 } }).on("change", () => {
  if (ignoreNextFileEvent) {
    ignoreNextFileEvent = false;
    return;
  }
  console.log("[VS Code] pipeline.yaml changed -> syncing to UI & Unity");
  if (loadYaml()) {
    broadcast({ type: "PIPELINE_UPDATE", pipeline: currentPipeline });
  }
});

// Watch Git branch switches once at startup
if (fs.existsSync(GIT_HEAD_PATH)) {
  chokidar.watch(GIT_HEAD_PATH).on("change", () => {
    const ref = fs.readFileSync(GIT_HEAD_PATH, "utf8").trim();
    const branch = ref.replace("ref: refs/heads/", "");
    console.log(`[Git] Switched branch -> ${branch}`);
    if (loadYaml()) {
      broadcast({ type: "GIT_BRANCH_CHANGED", branch });
      broadcast({ type: "PIPELINE_UPDATE", pipeline: currentPipeline });
    }
  });
}

wss.on("connection", (ws) => {
  console.log("[WS] Client connected");

  if (currentPipeline) {
    ws.send(JSON.stringify({ type: "PIPELINE_UPDATE", pipeline: currentPipeline }));
  }

  ws.on("message", (rawMessage) => {
    try {
      const msg = JSON.parse(rawMessage.toString());

      if (msg.type === "UPDATE_FROM_UI" && msg.pipeline) {
        const nextYaml = yaml.dump(msg.pipeline, { indent: 2 });
        const prevYaml = fs.existsSync(YAML_PATH) ? fs.readFileSync(YAML_PATH, "utf8") : "";

        currentPipeline = msg.pipeline;
        if (nextYaml !== prevYaml) {
          ignoreNextFileEvent = true;
          fs.writeFileSync(YAML_PATH, nextYaml, "utf8");
        }
        broadcast({ type: "PIPELINE_UPDATE", pipeline: currentPipeline }, ws);
      }

      if (msg.type === "RESTART_NODE" && msg.nodeId) {
        broadcast(msg, ws);
        console.log(`[AR] Restarted node: ${msg.nodeId}`);
      }

      if (msg.type === "TELEMETRY_UPDATE" && msg.telemetry) {
        broadcast(msg, ws); // Forward Unity / external game telemetry directly to React
        return;
      }

      if (msg.type === "TRACE_REQUEST" || msg.type === "TRACE_UPDATE") {
        broadcast(msg, ws);
      }

      if (msg.type === "CHAOS_EVENT") {
        broadcast(msg, ws);
        console.log(`[Chaos] Triggered ${msg.chaosType}`);
      }

      if (msg.type === "ROLLBACK") {
        if (historyStack.length > 1) {
          historyStack.pop();
          const previous = JSON.parse(historyStack[historyStack.length - 1]);
          currentPipeline = previous;
          ignoreNextFileEvent = true;
          fs.writeFileSync(YAML_PATH, yaml.dump(currentPipeline, { indent: 2 }), "utf8");
          broadcast({ type: "PIPELINE_UPDATE", pipeline: currentPipeline });
          console.log("[Rollback] Reverted pipeline.yaml to previous snapshot");
        }
      }

      if (msg.type === "INJECT_LOAD") {
        broadcast(msg, ws);
        console.log(`[Chaos] Injecting ${msg.amount} crates into Unity`);
      }
    } catch (err) {
      console.error("[WS Message Error]:", err.message);
    }
  });
});

console.log(`Bridge running on ws://localhost:${PORT}`);
console.log(`Watching: ${YAML_PATH}`);