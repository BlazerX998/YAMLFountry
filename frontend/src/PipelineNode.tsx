import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Cpu, Database, Globe, Inbox, Server } from "lucide-react";

type NodeRole = "source" | "cache" | "worker" | "dlq" | "sink";

export type CustomNodeData = {
  rawLabel: string;
  nodeType: NodeRole;
  capacity: number;
  currentLoad?: number;
  hitRate?: number;
  costPerMin?: number;
};

const ROLE_META: Record<NodeRole, { color: string; icon: React.ReactNode }> = {
  source: { color: "#10b981", icon: <Globe size={14} /> },
  cache: { color: "#3b82f6", icon: <Database size={14} /> },
  worker: { color: "#f59e0b", icon: <Cpu size={14} /> },
  dlq: { color: "#ec4899", icon: <Inbox size={14} /> },
  sink: { color: "#8b5cf6", icon: <Server size={14} /> },
};

export function PipelineNodeCard({ data, selected }: NodeProps) {
  const d = data as unknown as CustomNodeData;
  const meta = ROLE_META[d.nodeType] || ROLE_META.worker;
  const load = d.currentLoad ?? 0;
  const loadPct = Math.min(100, Math.round((load / Math.max(d.capacity, 1)) * 100));
  const isOverloaded = load > d.capacity;

  const borderColor = isOverloaded
    ? "#ef4444"
    : selected
    ? "#ffffff"
    : meta.color;

  return (
    <div
      style={{
        width: "190px",
        background: "#0f141e",
        border: `1.5px solid ${borderColor}`,
        borderRadius: "10px",
        boxShadow: isOverloaded
          ? "0 0 16px rgba(239, 68, 68, 0.45)"
          : `0 4px 14px rgba(0, 0, 0, 0.45)`,
        fontFamily: "monospace",
        color: "#f8fafc",
        overflow: "hidden",
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: meta.color, width: 8, height: 8 }} />

      {/* Node Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 10px",
          background: "rgba(255,255,255,0.03)",
          borderBottom: "1px solid #1e293b",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px", color: meta.color }}>
          {meta.icon}
          <span style={{ fontSize: "12px", fontWeight: 700, color: "#f8fafc" }}>
            {d.rawLabel}
          </span>
        </div>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: isOverloaded ? "#ef4444" : "#10b981",
          }}
        />
      </div>

      {/* Metrics Body */}
      <div style={{ padding: "8px 10px", fontSize: "11px", color: "#94a3b8" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}>
          <span>LOAD</span>
          <span style={{ color: isOverloaded ? "#f87171" : "#e2e8f0", fontVariantNumeric: "tabular-nums" }}>
            {load} / {d.capacity}
          </span>
        </div>

        {/* Live Utilization Bar */}
        <div style={{ width: "100%", height: "5px", background: "#1e293b", borderRadius: "999px", overflow: "hidden" }}>
          <div
            style={{
              width: `${loadPct}%`,
              height: "100%",
              background: isOverloaded ? "#ef4444" : loadPct > 75 ? "#f59e0b" : meta.color,
              transition: "width 0.2s ease",
            }}
          />
        </div>

        {/* Footer Tags */}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: "8px", fontSize: "10px" }}>
          <span style={{ textTransform: "uppercase", color: meta.color }}>{d.nodeType}</span>
          {d.nodeType === "cache" && d.hitRate !== undefined ? (
            <span>HIT {Math.round(d.hitRate * 100)}%</span>
          ) : (
            <span>${d.costPerMin ?? 0}/m</span>
          )}
        </div>
      </div>

      <Handle type="source" position={Position.Right} style={{ background: meta.color, width: 8, height: 8 }} />
    </div>
  );
}