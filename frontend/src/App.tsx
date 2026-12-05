import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Unity, useUnityContext } from "react-unity-webgl";
import {
  Activity,
  AlertTriangle,
  Cpu,
  Database,
  DollarSign,
  Flame,
  Globe,
  Inbox,
  Play,
  RotateCcw,
  Server,
  ShieldCheck,
  Skull,
  Square,
  Terminal,
  Timer,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { PipelineNodeCard, type CustomNodeData } from "./PipelineNode";

type NodeRole = "source" | "cache" | "worker" | "dlq" | "sink";
type ChaosType = "DDOS" | "CACHE_FLUSH" | "ZONE_OUTAGE" | "MEMORY_LEAK";

type TraceSpan = { nodeId: string; label: string; durationMs: number; status: string };
type TraceData = { traceId: string; spans: TraceSpan[]; completed: boolean };

type PipelineNode = {
  id: string;
  type: NodeRole;
  label: string;
  x: number;
  y: number;
  capacity: number;
  hitRate?: number;
};

type PipelineEdge = {
  id: string;
  source: string;
  target: string;
};

type ScenarioConfig = {
  name: string;
  durationSeconds: number;
  targetSlaPercent: number;
  maxBudgetPerMin: number;
};

type Telemetry = {
  throughput: number;
  activeCrates: number;
  droppedCrates: number;
  slaPercent: number;
  avgLatencyMs?: number;
  bottleneckNode: string;
  nodeLoads?: { id: string; load: number }[];
};

type LogEntry = {
  time: string;
  level: "INFO" | "WARN" | "ERR";
  message: string;
};

const nodeTypes = {
  pipelineNode: PipelineNodeCard,
} satisfies NodeTypes;

const NODE_COLORS: Record<NodeRole, string> = {
  source: "#10b981",
  cache: "#3b82f6",
  worker: "#f59e0b",
  dlq: "#ec4899",
  sink: "#8b5cf6",
};

const COST_PER_CAPACITY: Record<NodeRole, number> = {
  source: 0,
  sink: 0,
  worker: 10,
  cache: 15,
  dlq: 5,
};

function createFlowNode(n: PipelineNode, currentLoad = 0): Node {
  return {
    id: n.id,
    type: "pipelineNode",
    position: { x: n.x, y: n.y },
    data: {
      rawLabel: n.label,
      nodeType: n.type,
      capacity: n.capacity,
      currentLoad,
      hitRate: n.hitRate,
      costPerMin: n.capacity * (COST_PER_CAPACITY[n.type] ?? 10),
    } satisfies CustomNodeData,
  };
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeTrace, setActiveTrace] = useState<TraceData | null>(null);

  const [connected, setConnected] = useState(false);
  const [yamlError, setYamlError] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(true);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [scenario, setScenario] = useState<ScenarioConfig>({
    name: "Black Friday Spike",
    durationSeconds: 60,
    targetSlaPercent: 98.0,
    maxBudgetPerMin: 450,
  });

  const [telemetry, setTelemetry] = useState<Telemetry>({
    throughput: 0,
    activeCrates: 0,
    droppedCrates: 0,
    slaPercent: 100,
    bottleneckNode: "None",
  });

  const [throughputHistory, setThroughputHistory] = useState<number[]>(Array(20).fill(0));
  const [missionRunning, setMissionRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [showReport, setShowReport] = useState(false);
  const [peakThroughput, setPeakThroughput] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const scenarioRef = useRef<ScenarioConfig>(scenario);

  useEffect(() => {
    scenarioRef.current = scenario;
  }, [scenario]);

  const { unityProvider, isLoaded, loadingProgression } = useUnityContext({
    loaderUrl: "/unity-build/Build.loader.js",
    dataUrl: "/unity-build/Build.data",
    frameworkUrl: "/unity-build/Build.framework.js",
    codeUrl: "/unity-build/Build.wasm",
  });

  const addLog = useCallback((level: LogEntry["level"], message: string) => {
    const time = new Date().toLocaleTimeString([], { hour12: false });
    setLogs((prev) => [{ time, level, message }, ...prev].slice(0, 40));
  }, []);

  // Live Cloud Cost ($/min)
  const currentBudget = useMemo(() => {
    return nodes.reduce((sum, n) => {
      const d = n.data as unknown as CustomNodeData;
      return sum + (d.capacity || 0) * (COST_PER_CAPACITY[d.nodeType] ?? 10);
    }, 0);
  }, [nodes]);

  const isOverBudget = currentBudget > scenario.maxBudgetPerMin;
  const isSlaBreached = telemetry.slaPercent < scenario.targetSlaPercent;

  // Mission Countdown Timer
  useEffect(() => {
    if (!missionRunning) return;

    const id = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          setMissionRunning(false);
          setShowReport(true);
          addLog("INFO", "Mission completed. Post-mortem report generated.");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(id);
  }, [missionRunning, addLog]);

  // Sync React Flow -> Bridge -> pipeline.yaml -> Unity
  const pushGraphToBridge = useCallback((nextNodes: Node[], nextEdges: Edge[]) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;

    const pipeline = {
      scenario: scenarioRef.current,
      nodes: nextNodes.map((n) => {
        const d = n.data as unknown as CustomNodeData;
        const base: PipelineNode = {
          id: n.id,
          type: d.nodeType || "worker",
          label: d.rawLabel || n.id,
          x: Math.round(n.position.x),
          y: Math.round(n.position.y),
          capacity: d.capacity || 10,
        };
        if (d.hitRate !== undefined) base.hitRate = d.hitRate;
        return base;
      }),
      edges: nextEdges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      })),
    };

    wsRef.current.send(JSON.stringify({ type: "UPDATE_FROM_UI", pipeline }));
  }, []);

  // WebSocket Connection
  useEffect(() => {
    const ws = new WebSocket("ws://localhost:8080");
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      addLog("INFO", "Connected to YAMLFoundry Bridge (ws://localhost:8080)");
    };
    ws.onclose = () => {
      setConnected(false);
      addLog("WARN", "Disconnected from Bridge");
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === "YAML_ERROR") {
        setYamlError(msg.error);
        if (msg.error) addLog("ERR", `YAML Syntax Error: ${msg.error}`);
        return;
      }

      if (msg.type === "GIT_BRANCH_CHANGED") {
        addLog("INFO", `Git branch switched to '${msg.branch}' — topology reloaded`);
        return;
      }

      if (msg.type === "TRACE_UPDATE" && msg.trace) {
        setActiveTrace(msg.trace);
        return;
      }

      if (msg.type === "RESTART_NODE") {
        addLog("WARN", `AR Tap: Restarted node '${msg.nodeId}'`);
        return;
      }

      if (msg.type === "PIPELINE_UPDATE" && msg.pipeline) {
        setYamlError(null);
        if (msg.pipeline.scenario) {
          setScenario(msg.pipeline.scenario);
        }
        setNodes(msg.pipeline.nodes.map((n: PipelineNode) => createFlowNode(n)));
        setEdges(
          msg.pipeline.edges.map((e: PipelineEdge) => ({
            id: e.id,
            source: e.source,
            target: e.target,
            animated: true,
            style: { stroke: "#38bdf8", strokeWidth: 2 },
          }))
        );
        addLog("INFO", `Synced ${msg.pipeline.nodes.length} nodes from pipeline.yaml`);
      }

      if (msg.type === "TELEMETRY_UPDATE" && msg.telemetry) {
        const t: Telemetry = msg.telemetry;
        setTelemetry(t);
        setPeakThroughput((p) => Math.max(p, t.throughput ?? 0));
        setThroughputHistory((prev) => [...prev.slice(1), t.throughput ?? 0]);

        if (t.nodeLoads && t.nodeLoads.length > 0) {
          const loadMap = new Map(t.nodeLoads.map((entry) => [entry.id, entry.load]));
          const overloadedIds = new Set<string>();

          setNodes((nds) =>
            nds.map((n) => {
              const d = n.data as unknown as CustomNodeData;
              const liveLoad = loadMap.get(n.id) ?? 0;
              if (liveLoad > d.capacity) overloadedIds.add(n.id);
              return { ...n, data: { ...d, currentLoad: liveLoad } };
            })
          );

          setEdges((eds) =>
            eds.map((e) => ({
              ...e,
              style: {
                stroke: overloadedIds.has(e.target) ? "#ef4444" : "#38bdf8",
                strokeWidth: overloadedIds.has(e.target) ? 3 : 2,
              },
            }))
          );
        }
      }
    };

    return () => ws.close();
  }, [setNodes, setEdges, addLog]);

  // React Flow Handlers
  const onConnect = useCallback(
    (connection: Connection) => {
      const nextEdges = addEdge(
        { ...connection, animated: true, style: { stroke: "#38bdf8", strokeWidth: 2 } },
        edges
      );
      setEdges(nextEdges);
      pushGraphToBridge(nodes, nextEdges);
    },
    [edges, nodes, setEdges, pushGraphToBridge]
  );

  const onNodeDragStop = useCallback(() => {
    pushGraphToBridge(nodes, edges);
  }, [nodes, edges, pushGraphToBridge]);

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      const deletedIds = new Set(deleted.map((d) => d.id));
      const remainingNodes = nodes.filter((n) => !deletedIds.has(n.id));
      const remainingEdges = edges.filter(
        (e) => !deletedIds.has(e.source) && !deletedIds.has(e.target)
      );
      if (selectedNodeId && deletedIds.has(selectedNodeId)) setSelectedNodeId(null);
      pushGraphToBridge(remainingNodes, remainingEdges);
    },
    [nodes, edges, selectedNodeId, pushGraphToBridge]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const deletedIds = new Set(deleted.map((d) => d.id));
      const remainingEdges = edges.filter((e) => !deletedIds.has(e.id));
      pushGraphToBridge(nodes, remainingEdges);
    },
    [nodes, edges, pushGraphToBridge]
  );

  // Palette & Inspector Actions
  const addNode = (role: NodeRole) => {
    const suffix = Date.now().toString().slice(-3);
    const newNode = createFlowNode({
      id: `${role}-${suffix}`,
      type: role,
      label: `${role.toUpperCase()} ${suffix}`,
      x: 260 + Math.floor(Math.random() * 120),
      y: 120 + Math.floor(Math.random() * 180),
      capacity: role === "dlq" ? 25 : 12,
      ...(role === "cache" ? { hitRate: 0.65 } : {}),
    });
    const nextNodes = [...nodes, newNode];
    setNodes(nextNodes);
    pushGraphToBridge(nextNodes, edges);
    addLog("INFO", `Added ${role} node (${newNode.id})`);
  };

  const updateSelectedNode = (patch: Partial<CustomNodeData>) => {
    if (!selectedNodeId) return;
    const nextNodes = nodes.map((n) => {
      if (n.id !== selectedNodeId) return n;
      const d = n.data as unknown as CustomNodeData;
      const nextCap = patch.capacity ?? d.capacity;
      return {
        ...n,
        data: {
          ...d,
          ...patch,
          costPerMin: nextCap * (COST_PER_CAPACITY[d.nodeType] ?? 10),
        },
      };
    });
    setNodes(nextNodes);
    pushGraphToBridge(nextNodes, edges);
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    const target = nodes.find((n) => n.id === selectedNodeId);
    if (!target) return;
    const remainingNodes = nodes.filter((n) => n.id !== selectedNodeId);
    const remainingEdges = edges.filter(
      (e) => e.source !== selectedNodeId && e.target !== selectedNodeId
    );
    setNodes(remainingNodes);
    setEdges(remainingEdges);
    setSelectedNodeId(null);
    pushGraphToBridge(remainingNodes, remainingEdges);
    addLog("WARN", `Deleted node ${selectedNodeId}`);
  };

  // Chaos & Mission Controls
  const triggerChaos = (chaosType: ChaosType, label: string) => {
    wsRef.current?.send(JSON.stringify({ type: "CHAOS_EVENT", chaosType }));
    addLog("ERR", `CHAOS INJECTED: ${label}`);
  };

  const triggerRollback = () => {
    wsRef.current?.send(JSON.stringify({ type: "ROLLBACK" }));
    addLog("WARN", "Triggered Rollback to previous YAML snapshot");
  };

  const startMission = () => {
    setTimeLeft(scenario.durationSeconds);
    setPeakThroughput(0);
    setShowReport(false);
    setMissionRunning(true);
    addLog("INFO", `Started Mission: ${scenario.name} (${scenario.durationSeconds}s)`);
  };

  const stopMission = () => {
    setMissionRunning(false);
    setTimeLeft(scenario.durationSeconds);
    addLog("WARN", "Mission stopped manually by operator");
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const sparklinePoints = useMemo(() => {
    const max = Math.max(...throughputHistory, 10);
    return throughputHistory
      .map((val, i) => `${(i / 19) * 100},${24 - (val / max) * 20}`)
      .join(" ");
  }, [throughputHistory]);

  const missionGrade = useMemo(() => {
    if (peakThroughput <= 0 || isSlaBreached || isOverBudget) return "F";
    if (telemetry.slaPercent >= 99.5 && currentBudget <= scenario.maxBudgetPerMin * 0.85) return "S";
    if (telemetry.slaPercent >= 99.0) return "A";
    return "B";
  }, [peakThroughput, isSlaBreached, isOverBudget, telemetry.slaPercent, currentBudget, scenario.maxBudgetPerMin]);

  return (
    <div style={{ width: "100vw", height: "100vh", background: "#07090e", color: "#e2e8f0", display: "flex", flexDirection: "column", fontFamily: "monospace", overflow: "hidden" }}>
      {/* ZONE 1: Top Telemetry Bar */}
      <header style={{ height: "50px", padding: "0 16px", background: "#0f141e", borderBottom: "1px solid #1e293b", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Activity size={18} color="#10b981" />
          <strong style={{ fontSize: "14px", letterSpacing: "0.04em" }}>YAMLFOUNDRY</strong>
          <span style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "999px", background: connected ? "#064e3b" : "#7f1d1d", color: "#fff" }}>
            {connected ? "WS LIVE" : "OFFLINE"}
          </span>
        </div>

        {/* Live Tabular Metrics */}
        <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "12px", fontVariantNumeric: "tabular-nums" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <svg width="100" height="26" style={{ background: "#07090e", borderRadius: "4px", border: "1px solid #1e293b" }}>
              <polyline fill="none" stroke="#10b981" strokeWidth="2" points={sparklinePoints} />
            </svg>
            <span><strong>{telemetry.throughput.toFixed(1)}</strong>/s</span>
          </div>

          <span style={{ display: "flex", alignItems: "center", gap: "4px", color: isSlaBreached ? "#ef4444" : "#10b981" }}>
            <ShieldCheck size={14} /> SLA <strong>{telemetry.slaPercent.toFixed(1)}%</strong>
          </span>

          <span style={{ color: (telemetry.avgLatencyMs ?? 0) > 2500 ? "#f59e0b" : "#94a3b8" }}>
            Latency: <strong>{Math.round(telemetry.avgLatencyMs ?? 0)}ms</strong>
          </span>

          <span style={{ display: "flex", alignItems: "center", gap: "4px", color: isOverBudget ? "#ef4444" : "#38bdf8" }}>
            <DollarSign size={14} /> <strong>${currentBudget}</strong>/${scenario.maxBudgetPerMin}
          </span>

          <span style={{ color: telemetry.droppedCrates > 0 ? "#f87171" : "#94a3b8" }}>
            503s: <strong>{telemetry.droppedCrates}</strong>
          </span>

          <span style={{ display: "flex", alignItems: "center", gap: "4px", color: telemetry.bottleneckNode !== "None" ? "#f59e0b" : "#94a3b8" }}>
            <AlertTriangle size={14} /> <strong>{telemetry.bottleneckNode}</strong>
          </span>
        </div>

        {/* Mission & Rollback Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            onClick={missionRunning ? undefined : startMission}
            style={btnStyle(missionRunning ? "#065f46" : "#1e293b")}
          >
            {missionRunning ? <Timer size={13} /> : <Play size={13} />}
            {missionRunning ? `${timeLeft}s` : "Start Mission"}
          </button>

          {missionRunning && (
            <button onClick={stopMission} style={btnStyle("#7f1d1d")}>
              <Square size={13} /> Stop
            </button>
          )}

          <button
            onClick={() => {
              wsRef.current?.send(JSON.stringify({ type: "TRACE_REQUEST" }));
              addLog("INFO", "Injected Golden Crate for OpenTelemetry Trace");
            }}
            style={btnStyle("#854d0e")}
          >
            <Zap size={13} /> Trace Crate
          </button>

          <button onClick={triggerRollback} style={btnStyle("#1e293b")}>
            <RotateCcw size={13} /> Rollback
          </button>

          <button onClick={() => setShowLogs((s) => !s)} style={btnStyle(showLogs ? "#334155" : "#1e293b")}>
            <Terminal size={13} /> Logs
          </button>
        </div>
      </header>

      {/* YAML Syntax Error Banner */}
      {yamlError && (
        <div style={{ background: "#7f1d1d", color: "#fecaca", padding: "6px 16px", fontSize: "12px", display: "flex", alignItems: "center", gap: "8px", borderBottom: "1px solid #ef4444" }}>
          <XCircle size={15} />
          <strong>YAML Syntax Error:</strong> {yamlError}
        </div>
      )}

      {/* MAIN WORKSPACE */}
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* ZONE 2: Left Palette & Chaos Dock */}
        <aside style={{ width: "68px", background: "#0f141e", borderRight: "1px solid #1e293b", display: "flex", flexDirection: "column", alignItems: "center", padding: "10px 0", gap: "8px" }}>
          <span style={{ fontSize: "9px", color: "#64748b", letterSpacing: "0.08em" }}>ADD</span>
          <DockBtn title="Add Source" color={NODE_COLORS.source} onClick={() => addNode("source")} icon={<Globe size={16} />} />
          <DockBtn title="Add Cache" color={NODE_COLORS.cache} onClick={() => addNode("cache")} icon={<Database size={16} />} />
          <DockBtn title="Add Worker" color={NODE_COLORS.worker} onClick={() => addNode("worker")} icon={<Cpu size={16} />} />
          <DockBtn title="Add DLQ" color={NODE_COLORS.dlq} onClick={() => addNode("dlq")} icon={<Inbox size={16} />} />
          <DockBtn title="Add Sink" color={NODE_COLORS.sink} onClick={() => addNode("sink")} icon={<Server size={16} />} />

          <div style={{ width: "36px", height: "1px", background: "#1e293b", margin: "6px 0" }} />
          <span style={{ fontSize: "9px", color: "#ef4444", letterSpacing: "0.08em" }}>CHAOS</span>
          <DockBtn title="DDoS Flood" color="#ef4444" onClick={() => triggerChaos("DDOS", "DDoS Traffic Flood")} icon={<Zap size={16} />} />
          <DockBtn title="Cache Flush (0% Hit)" color="#f97316" onClick={() => triggerChaos("CACHE_FLUSH", "Redis Cache Flush")} icon={<Flame size={16} />} />
          <DockBtn title="Zone Outage" color="#dc2626" onClick={() => triggerChaos("ZONE_OUTAGE", "Worker Zone Outage")} icon={<Skull size={16} />} />
          <DockBtn title="Memory Leak" color="#eab308" onClick={() => triggerChaos("MEMORY_LEAK", "Worker Memory Leak")} icon={<AlertTriangle size={16} />} />
        </aside>

        {/* ZONE 3: Split Viewport (React Flow + Unity WebGL) */}
        <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", minWidth: 0, position: "relative" }}>
          {/* Left: 2D Blueprint Graph */}
          <div style={{ borderRight: "1px solid #1e293b", position: "relative" }}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeDragStop={onNodeDragStop}
              onNodesDelete={onNodesDelete}
              onEdgesDelete={onEdgesDelete}
              onNodeClick={(_, node) => setSelectedNodeId(node.id)}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
            >
              <Background color="#1e293b" gap={20} />
              <Controls />
              <MiniMap
                pannable
                zoomable
                style={{ background: "#0f141e", border: "1px solid #1e293b" }}
                nodeColor={(n) => NODE_COLORS[(n.data as unknown as CustomNodeData)?.nodeType] || "#64748b"}
              />
            </ReactFlow>

            {/* Floating Live Node Inspector */}
            {selectedNode && (
              <div style={{ position: "absolute", top: 12, right: 12, width: "220px", background: "#0f141e", border: "1px solid #334155", borderRadius: "10px", padding: "12px", boxShadow: "0 8px 24px rgba(0,0,0,0.6)", zIndex: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                  <strong style={{ fontSize: "12px" }}>{(selectedNode.data as unknown as CustomNodeData).rawLabel}</strong>
                  <button onClick={() => setSelectedNodeId(null)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer" }}>
                    <X size={14} />
                  </button>
                </div>

                <label style={{ display: "block", fontSize: "11px", color: "#94a3b8", marginBottom: "4px" }}>
                  Capacity: <strong>{(selectedNode.data as unknown as CustomNodeData).capacity}</strong>
                </label>
                <input
                  type="range"
                  min={2}
                  max={50}
                  value={(selectedNode.data as unknown as CustomNodeData).capacity}
                  onChange={(e) => updateSelectedNode({ capacity: Number(e.target.value) })}
                  style={{ width: "100%", marginBottom: "10px" }}
                />

                {(selectedNode.data as unknown as CustomNodeData).nodeType === "cache" && (
                  <>
                    <label style={{ display: "block", fontSize: "11px", color: "#94a3b8", marginBottom: "4px" }}>
                      Cache Hit Rate: <strong>{Math.round(((selectedNode.data as unknown as CustomNodeData).hitRate ?? 0.5) * 100)}%</strong>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(((selectedNode.data as unknown as CustomNodeData).hitRate ?? 0.5) * 100)}
                      onChange={(e) => updateSelectedNode({ hitRate: Number(e.target.value) / 100 })}
                      style={{ width: "100%", marginBottom: "10px" }}
                    />
                  </>
                )}

                <button onClick={deleteSelectedNode} style={{ ...btnStyle("#7f1d1d"), width: "100%", justifyContent: "center" }}>
                  <Trash2 size={12} /> Delete Node
                </button>
              </div>
            )}
          </div>

          {/* Right: 3D Unity WebGL Viewport */}
          <div style={{ position: "relative", background: "#05070a" }}>
            {!isLoaded && (
              <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", color: "#94a3b8", fontSize: "13px" }}>
                <div>Loading 3D Factory... {Math.round(loadingProgression * 100)}%</div>
                <div style={{ fontSize: "11px", color: "#64748b" }}>
                  Build Unity WebGL into <code>frontend/public/unity-build/</code>
                </div>
              </div>
            )}
            <Unity unityProvider={unityProvider} style={{ width: "100%", height: "100%", display: isLoaded ? "block" : "none" }} />
          </div>
        </div>
      </div>

      {/* ZONE 4: Collapsible Live Log Drawer */}
      {showLogs && (
        <div style={{ height: "130px", background: "#0b0f17", borderTop: "1px solid #1e293b", padding: "8px 14px", overflowY: "auto", fontSize: "11px" }}>
          {activeTrace && (
            <div style={{ marginBottom: "8px", paddingBottom: "8px", borderBottom: "1px solid #1e293b" }}>
              <div style={{ color: "#facc15", marginBottom: "4px" }}>
                <strong>TRACE {activeTrace.traceId}</strong> {activeTrace.completed ? "(COMPLETED)" : "(IN FLIGHT...)"}
              </div>
              {activeTrace.spans.map((s, idx) => (
                <div key={idx} style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "2px" }}>
                  <span style={{ width: "110px", color: "#cbd5e1" }}>{s.label}</span>
                  <div
                    style={{
                      height: "8px",
                      width: `${Math.min(260, Math.max(12, s.durationMs / 4))}px`,
                      background: s.status === "DROPPED_503" ? "#ef4444" : "#facc15",
                      borderRadius: "2px",
                    }}
                  />
                  <span style={{ color: "#94a3b8" }}>{Math.round(s.durationMs)}ms [{s.status}]</span>
                </div>
              ))}
            </div>
          )}
          {logs.map((l, idx) => (
            <div key={idx} style={{ marginBottom: "3px", color: l.level === "ERR" ? "#f87171" : l.level === "WARN" ? "#fbbf24" : "#94a3b8" }}>
              <span style={{ color: "#475569" }}>[{l.time}]</span> <strong>{l.level}</strong> {l.message}
            </div>
          ))}
        </div>
      )}

      {/* Post-Mortem Report Modal */}
      {showReport && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "grid", placeItems: "center", zIndex: 50 }}>
          <div style={{ width: "360px", background: "#0f141e", border: "1px solid #334155", borderRadius: "12px", padding: "20px", textAlign: "center" }}>
            <h3 style={{ margin: "0 0 8px", fontSize: "16px" }}>SRE POST-MORTEM // {scenario.name}</h3>
            <div style={{ fontSize: "48px", fontWeight: "bold", color: missionGrade === "F" ? "#ef4444" : "#10b981", margin: "10px 0" }}>
              GRADE: {missionGrade}
            </div>
            <div style={{ fontSize: "12px", color: "#cbd5e1", display: "grid", gap: "6px", textAlign: "left", margin: "14px 0" }}>
              <div>Final SLA: <strong>{telemetry.slaPercent.toFixed(1)}%</strong> (Target: {scenario.targetSlaPercent}%)</div>
              <div>Cloud Spend: <strong>${currentBudget}/min</strong> (Max: ${scenario.maxBudgetPerMin}/min)</div>
              <div>Peak Throughput: <strong>{peakThroughput.toFixed(1)} crates/s</strong></div>
              <div>Total 503 Drops: <strong>{telemetry.droppedCrates}</strong></div>
            </div>
            <button onClick={() => setShowReport(false)} style={{ ...btnStyle("#2563eb", true), width: "100%", justifyContent: "center" }}>
              Close Report
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function DockBtn({ title, color, onClick, icon }: { title: string; color: string; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      style={{
        width: "40px",
        height: "40px",
        borderRadius: "8px",
        background: "#111827",
        border: `1px solid ${color}`,
        color,
        display: "grid",
        placeItems: "center",
        cursor: "pointer",
      }}
    >
      {icon}
    </button>
  );
}

function btnStyle(bg: string, bold = false): React.CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: "5px",
    background: bg,
    color: "#f8fafc",
    border: "1px solid #334155",
    padding: "6px 10px",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "12px",
    fontFamily: "monospace",
    fontWeight: bold ? "bold" : "normal",
  };
}