using System;
using System.Collections.Generic;

[Serializable]
public class PipelineData
{
    public List<PipelineNodeData> nodes = new List<PipelineNodeData>();
    public List<PipelineEdgeData> edges = new List<PipelineEdgeData>();
}

[Serializable]
public class PipelineNodeData
{
    public string id;
    public string type;
    public string label;
    public float x;
    public float y;
    public int capacity;
    public float hitRate = 0.5f; // Used by cache nodes
}

[Serializable]
public class PipelineEdgeData
{
    public string id;
    public string source;
    public string target;
}

[Serializable]
public class WsMessage
{
    public string type;
    public PipelineData pipeline;
    public TelemetryData telemetry;
    public int amount;
    public string chaosType;
    public string nodeId; 
}

public class WsMessage
{
    public string type;
    public PipelineData pipeline;
    public TelemetryData telemetry;
    public int amount;
    public string chaosType; 
}

[Serializable]
public class NodeLoadEntry
{
    public string id;
    public int load;
}

[Serializable]
public class TelemetryData
{
    public float throughput;
    public int activeCrates;
    public int droppedCrates;
    public float slaPercent;
    public float avgLatencyMs; 
    public string bottleneckNode;
    public List<NodeLoadEntry> nodeLoads = new List<NodeLoadEntry>();
}

[Serializable]
public class AutoscaleConfig
{
    public int min = 1;
    public int max = 1;
    public int targetLoadPercent = 80;
    public float coldStartSeconds = 5f;
}

[Serializable]
public class TraceSpan
{
    public string nodeId;
    public string label;
    public float durationMs;
    public string status;
}

[Serializable]
public class TraceData
{
    public string traceId;
    public List<TraceSpan> spans = new List<TraceSpan>();
    public bool completed;
}
