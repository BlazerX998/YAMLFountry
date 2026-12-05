using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Pool;
using NativeWebSocket;

public class PipelineManager : MonoBehaviour
{
    [Header("Connection")]
    public string wsUrl = "ws://localhost:8080";

    [Header("Simulation")]
    public float coordinateScale = 0.03f;
    public float crateSpeed = 4.5f;
    public float spawnInterval = 0.8f;

    [Header("AR Support")]
public Transform factoryRoot; // Assign an empty GameObject (or leave null for desktop)

private float latencySumMs;
private int latencySamples;

    private const int MAX_HOPS = 10;

    private WebSocket websocket;
    private PipelineData currentPipeline;
    private ObjectPool<GameObject> cratePool;

    private readonly Dictionary<string, GameObject> spawnedNodes = new Dictionary<string, GameObject>();
    private readonly Dictionary<string, TextMesh> nodeLabels = new Dictionary<string, TextMesh>();
    private readonly Dictionary<string, PipelineNodeData> RecordTraceSpannodeLookup = new Dictionary<string, PipelineNodeData>();
    private readonly Dictionary<string, int> nodeLoad = new Dictionary<string, int>();
    private readonly List<GameObject> spawnedEdges = new List<GameObject>();
    private readonly List<CrateAgent> activeCrates = new List<CrateAgent>();

    private bool nextCrateIsTraced = false;
private readonly Dictionary<string, List<GameObject>> nodeReplicas = new Dictionary<string, List<GameObject>>();
private readonly Dictionary<string, bool> isScalingUp = new Dictionary<string, bool>();

    private float spawnTimer;
    private float telemetryTimer;
    private int deliveredThisSecond;
    private int totalDelivered;
    private int totalDropped;

    private class CrateAgent
    {
        public GameObject obj;
        public string currentNodeId;
        public float spawnTime;
        public string targetNodeId;
        public Vector3 startPos;
        public Vector3 endPos;
        public float progress;
        public int hops;
        public bool isTraced;
        public string traceId;
        public float hopEnterTime;
        public List<TraceSpan> spans;
    }

    async void Start()
    {
        InitializeCratePool();
        if (factoryRoot == null) factoryRoot = this.transform;

        websocket = new WebSocket(wsUrl);

        websocket.OnOpen += () => Debug.Log("[YAMLForge] Connected to Pipeline Bridge");
        websocket.OnError += (e) => Debug.LogError("[YAMLForge] WS Error: " + e);
        websocket.OnClose += (e) => Debug.Log("[YAMLForge] WS Closed");

        websocket.OnMessage += (bytes) =>
        {
            string json = Encoding.UTF8.GetString(bytes);
            WsMessage msg = JsonUtility.FromJson<WsMessage>(json);

            if (msg == null) return;

            if (msg.type == "PIPELINE_UPDATE" && msg.pipeline != null)
            {
                RebuildFactory(msg.pipeline);
            }
            else if (msg.type == "INJECT_LOAD")
            {
                SpawnBurst(msg.amount > 0 ? msg.amount : 15);
            }
            else if (msg.type == "CHAOS_EVENT")
            {
                  HandleChaosEvent(msg.chaosType);
            }
        };

        await websocket.Connect();
    }

    void HandleChaosEvent(string chaosType)
{
    if (currentPipeline == null) return;

    switch (chaosType)
    {
        case "DDOS":
            SpawnBurst(35);
            break;
        case "CACHE_FLUSH":
            foreach (var n in currentPipeline.nodes)
                if (n.type == "cache") n.hitRate = 0f;
            break;
        case "ZONE_OUTAGE":
            foreach (var n in currentPipeline.nodes)
            {
                if (n.type == "worker") { n.capacity = 1; break; }
            }
            break;
        case "MEMORY_LEAK":
            foreach (var n in currentPipeline.nodes)
                if (n.type == "worker") n.capacity = Mathf.Max(1, n.capacity - 3);
            break;
    }
}

    void InitializeCratePool()
{
    cratePool = new ObjectPool<GameObject>(
        createFunc: () =>
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            go.name = "Crate";
            go.transform.SetParent(factoryRoot, false);
            go.transform.localScale = Vector3.one * 0.4f;
            go.GetComponent<Renderer>().material = CreateMaterial(Color.cyan);

            var rb = go.GetComponent<Rigidbody>();
            if (rb != null)
            {
                if (!rb.isKinematic)
        {
            rb.linearVelocity = Vector3.zero;
            rb.angularVelocity = Vector3.zero;
        }
        rb.isKinematic = true;
        }
            return go;
        },
        actionOnGet: (go) =>
        {
            go.GetComponent<Renderer>().material.color = Color.cyan;
            var rb = go.GetComponent<Rigidbody>();
            rb.isKinematic = true;
            rb.linearVelocity = Vector3.zero;
            go.SetActive(true);
        },
        actionOnRelease: (go) => go.SetActive(false),
        actionOnDestroy: (go) => Destroy(go),
        defaultCapacity: 50,
        maxSize: 500
    );
}
    void Update()
    {
#if !UNITY_WEBGL || UNITY_EDITOR
        websocket?.DispatchMessageQueue();
#endif
        if (currentPipeline == null) return;

        // Auto-spawn crates from source nodes
        spawnTimer += Time.deltaTime;
        if (spawnTimer >= spawnInterval)
        {
            spawnTimer = 0f;
            SpawnBurst(1);
        }

        UpdateCrates();
        UpdateNodeVisuals();
        EvaluateAutoscaling();

        // Stream telemetry every 1 second
        telemetryTimer += Time.deltaTime;
        if (telemetryTimer >= 1f)
        {
            SendTelemetry();
            deliveredThisSecond = 0;
            telemetryTimer = 0f;
        }
    }

  void RebuildFactory(PipelineData data)
    {
        currentPipeline = data;

        foreach (var c in activeCrates)
        {
            if (c.obj != null) cratePool.Release(c.obj);
        }

        foreach (var list in nodeReplicas.Values)
        foreach (var rep in list) Destroy(rep);
       nodeReplicas.Clear();
        isScalingUp.Clear();
        activeCrates.Clear();

        foreach (var go in spawnedNodes.Values) Destroy(go);
        foreach (var line in spawnedEdges) Destroy(line);

        spawnedNodes.Clear();
        nodeLabels.Clear();
        nodeLookup.Clear();
        nodeLoad.Clear();
        spawnedEdges.Clear();

        totalDelivered = 0;
        totalDropped = 0;
        deliveredThisSecond = 0;

        // Spawn 3D Nodes inside factoryRoot
        foreach (var node in data.nodes)
        {
            PrimitiveType shape = node.type switch
            {
                "source" => PrimitiveType.Cylinder,
                "cache" => PrimitiveType.Sphere,
                "dlq" => PrimitiveType.Cube,
                "sink" => PrimitiveType.Capsule,
                _ => PrimitiveType.Cube
            };

            GameObject go = GameObject.CreatePrimitive(shape);
            go.name = $"{node.type}_{node.id}";
            go.transform.SetParent(factoryRoot, false);
            go.transform.localPosition = new Vector3(node.x * coordinateScale, 0f, -node.y * coordinateScale);
            go.transform.localScale = node.type == "dlq"
                ? new Vector3(1.6f, 0.8f, 1.6f)
                : Vector3.one * 1.4f;

            go.GetComponent<Renderer>().material = CreateMaterial(GetColorForType(node.type));

            GameObject labelObj = new GameObject("Label");
            labelObj.transform.SetParent(go.transform, false);
            labelObj.transform.localPosition = new Vector3(0f, 1.3f, 0f);
            labelObj.transform.localRotation = Quaternion.Euler(45f, 0f, 0f);

            TextMesh tm = labelObj.AddComponent<TextMesh>();
            tm.text = $"{node.label}\n[0/{node.capacity}]";
            tm.fontSize = 28;
            tm.characterSize = 0.12f;
            tm.anchor = TextAnchor.MiddleCenter;
            tm.alignment = TextAlignment.Center;
            tm.color = Color.white;

            spawnedNodes[node.id] = go;
            nodeLabels[node.id] = tm;
            nodeLookup[node.id] = node;
            nodeLoad[node.id] = 0;
            nodeReplicas[node.id] = new List<GameObject>();
            isScalingUp[node.id] = false;
        }

        // Draw Conveyor Edges inside factoryRoot
        foreach (var edge in data.edges)
        {
            if (!spawnedNodes.ContainsKey(edge.source) || !spawnedNodes.ContainsKey(edge.target))
                continue;

            GameObject lineObj = new GameObject($"Edge_{edge.id}");
            lineObj.transform.SetParent(factoryRoot, false);

            var lr = lineObj.AddComponent<LineRenderer>();
            lr.useWorldSpace = false;
            lr.positionCount = 2;
            lr.startWidth = 0.14f;
            lr.endWidth = 0.14f;
            lr.material = CreateMaterial(new Color(0.37f, 0.65f, 0.98f));
            lr.SetPosition(0, spawnedNodes[edge.source].transform.localPosition);
            lr.SetPosition(1, spawnedNodes[edge.target].transform.localPosition);

            spawnedEdges.Add(lineObj);
        }
    }

   void SpawnBurst(int count)
    {
        if (currentPipeline == null) return;

        foreach (var node in currentPipeline.nodes)
        {
            if (node.type != "source") continue;

            for (int i = 0; i < count; i++)
            {
                string nextTarget = GetRandomNextTarget(node.id);
                if (string.IsNullOrEmpty(nextTarget)) continue;

                GameObject crateObj = cratePool.Get();
                bool traced = nextCrateIsTraced;
                if (traced)
                {
                    nextCrateIsTraced = false;
                    crateObj.GetComponent<Renderer>().material.color = Color.yellow;
                    var trail = crateObj.GetComponent<TrailRenderer>() ?? crateObj.AddComponent<TrailRenderer>();
                    trail.time = 1.2f;
                    trail.startWidth = 0.28f;
                    trail.endWidth = 0.02f;
                    trail.material = CreateMaterial(Color.yellow);
                    trail.Clear();
                }
                Vector3 start = spawnedNodes[node.id].transform.localPosition
                    + new Vector3(UnityEngine.Random.Range(-0.35f, 0.35f), 0.7f, UnityEngine.Random.Range(-0.35f, 0.35f));
                Vector3 end = spawnedNodes[nextTarget].transform.localPosition + new Vector3(0f, 0.7f, 0f);
                crateObj.transform.localPosition = start;

                activeCrates.Add(new CrateAgent
                {
                    obj = crateObj,
                    currentNodeId = node.id,
                    targetNodeId = nextTarget,
                    startPos = start,
                    endPos = end,
                    progress = 0f,
                    hops = 0,
                    spawnTime = Time.time,
                    isTraced = traced,
                    traceId = traced ? $"tr-{UnityEngine.Random.Range(1000, 9999)}" : null,
                    hopEnterTime = Time.time,
                    spans = traced ? new List<TraceSpan>() : null
                });

                nodeLoad[nextTarget]++;
            }
        }
    }

    void UpdateCrates()
    {
        for (int i = activeCrates.Count - 1; i >= 0; i--)
        {
            var crate = activeCrates[i];

            float capacityFactor = nodeLookup.ContainsKey(crate.targetNodeId)
                ? Mathf.Clamp(nodeLookup[crate.targetNodeId].capacity / 10f, 0.35f, 2.5f)
                : 1f;

            float dist = Mathf.Max(Vector3.Distance(crate.startPos, crate.endPos), 0.1f);
            crate.progress += (Time.deltaTime * crateSpeed * capacityFactor) / dist;
            crate.obj.transform.localPosition = Vector3.Lerp(crate.startPos, crate.endPos, crate.progress);
            if (crate.progress < 1f) continue;

            nodeLoad[crate.targetNodeId] = Mathf.Max(0, nodeLoad[crate.targetNodeId] - 1);
            var reachedNode = nodeLookup[crate.targetNodeId];

            // 1. Cycle protection (TTL)
            crate.hops++;
            if (crate.hops > MAX_HOPS)
            {
                DropCrate(i);
                continue;
            }

            // 2. Backpressure / HTTP 503 Check
            if (nodeLoad[crate.targetNodeId] >= reachedNode.capacity && reachedNode.type != "dlq")
            {
                string dlqTarget = GetNextTargetByType(crate.targetNodeId, "dlq");
                if (!string.IsNullOrEmpty(dlqTarget))
                {
                    RouteCrateTo(crate, crate.targetNodeId, dlqTarget);
                    continue;
                }

                DropCrate(i);
                continue;
            }

            // 3. Cache Hit-Rate Check (Instant resolution)
            if (reachedNode.type == "cache" && UnityEngine.Random.value <= reachedNode.hitRate)
            {
                DeliverCrate(i);
                continue;
            }

            // 4. Normal Routing
            string nextTarget = GetRandomNextTarget(crate.targetNodeId);
            if (string.IsNullOrEmpty(nextTarget))
            {
                DeliverCrate(i);
            }
            else
            {
                RouteCrateTo(crate, crate.targetNodeId, nextTarget);
            }
        }
    }

    void RouteCrateTo(CrateAgent crate, string fromId, string toId)
    {
        crate.currentNodeId = fromId;
        crate.targetNodeId = toId;
        crate.startPos = crate.endPos;
        crate.endPos = spawnedNodes[toId].transform.localPosition + new Vector3(0f, 0.7f, 0f);
        crate.progress = 0f;
        nodeLoad[toId]++;
        
    }

void DeliverCrate(int index)
{
    var crate = activeCrates[index];
    latencySumMs += (Time.time - crate.spawnTime) * 1000f;
    latencySamples++;

    deliveredThisSecond++;
    totalDelivered++;
    cratePool.Release(crate.obj);
    activeCrates.RemoveAt(index);
}
void DropCrate(int index)
{
    totalDropped++;
    GameObject crateObj = activeCrates[index].obj;
    activeCrates.RemoveAt(index);
    StartCoroutine(PhysicalDropRoutine(crateObj));
}
System.Collections.IEnumerator PhysicalDropRoutine(GameObject crateObj)
{
    crateObj.GetComponent<Renderer>().material.color = Color.red;
    var rb = crateObj.GetComponent<Rigidbody>();
    rb.isKinematic = false;
    rb.AddForce(new Vector3(UnityEngine.Random.Range(-2f, 2f), 3f, UnityEngine.Random.Range(-2f, 2f)), ForceMode.Impulse);

    yield return new WaitForSeconds(0.75f);

    if (crateObj != null) cratePool.Release(crateObj);
}

    void UpdateNodeVisuals()
    {
        foreach (var kvp in spawnedNodes)
        {
            string id = kvp.Key;
            var data = nodeLookup[id];
            int load = nodeLoad[id];
            bool overloaded = load > data.capacity;

            kvp.Value.GetComponent<Renderer>().material.color = overloaded
                ? Color.red
                : GetColorForType(data.type);

            if (nodeLabels.TryGetValue(id, out TextMesh tm))
            {
                tm.text = $"{data.label}\n[{load}/{data.capacity}]";
                tm.color = overloaded ? Color.red : Color.white;
            }

            if (Camera.main != null)
{
    tm.transform.rotation = Camera.main.transform.rotation;
}
        }
    }

    string GetRandomNextTarget(string sourceId)
    {
        var targets = new List<string>();
        foreach (var e in currentPipeline.edges)
        {
            if (e.source == sourceId && spawnedNodes.ContainsKey(e.target))
                targets.Add(e.target);
        }
        return targets.Count == 0 ? null : targets[UnityEngine.Random.Range(0, targets.Count)];
    }

    string GetNextTargetByType(string sourceId, string targetType)
    {
        foreach (var e in currentPipeline.edges)
        {
            if (e.source == sourceId && nodeLookup.ContainsKey(e.target) && nodeLookup[e.target].type == targetType)
                return e.target;
        }
        return null;
    }

    async void SendTelemetry()
    {
        if (websocket == null || websocket.State != WebSocketState.Open) return;

        string bottleneck = "None";
        int maxOverload = 0;
        var loads = new List<NodeLoadEntry>();
         foreach (var kvp in nodeLoad)
         loads.Add(new NodeLoadEntry { id = kvp.Key, load = kvp.Value });

// Add `nodeLoads = loads` inside `new TelemetryData { ... }`

        foreach (var kvp in nodeLoad)
        {
            int excess = kvp.Value - nodeLookup[kvp.Key].capacity;
            if (excess > maxOverload)
            {
                maxOverload = excess;
                bottleneck = nodeLookup[kvp.Key].label;
            }
        }

        int totalProcessed = totalDelivered + totalDropped;
        float sla = totalProcessed == 0 ? 100f : ((float)totalDelivered / totalProcessed) * 100f;

        var msg = new WsMessage
        {
            type = "TELEMETRY_UPDATE",
            telemetry = new TelemetryData
            {
                throughput = deliveredThisSecond,
                activeCrates = activeCrates.Count,
                droppedCrates = totalDropped,
                slaPercent = sla,
                bottleneckNode = bottleneck
            }
        };

        await websocket.SendText(JsonUtility.ToJson(msg));
    }

    async void RecordTraceSpan(CrateAgent crate, string nodeId, string status, bool completed)
{
    if (!crate.isTraced || crate.spans == null) return;

    float ms = (Time.time - crate.hopEnterTime) * 1000f;
    crate.hopEnterTime = Time.time;

    crate.spans.Add(new TraceSpan
    {
        nodeId = nodeId,
        label = nodeLookup.ContainsKey(nodeId) ? nodeLookup[nodeId].label : nodeId,
        durationMs = ms,
        status = status
    });

    if (websocket != null && websocket.State == WebSocketState.Open)
    {
        var msg = new WsMessage
        {
            type = "TRACE_UPDATE",
            trace = new TraceData { traceId = crate.traceId, spans = crate.spans, completed = completed }
        };
        await websocket.SendText(JsonUtility.ToJson(msg));
    }
}

    Color GetColorForType(string type) => type switch
    {
        "source" => new Color(0.06f, 0.72f, 0.50f), // Emerald
        "cache" => new Color(0.23f, 0.51f, 0.96f),  // Blue
        "dlq" => new Color(0.93f, 0.28f, 0.60f),    // Pink
        "sink" => new Color(0.54f, 0.36f, 0.96f),   // Purple
        _ => new Color(0.96f, 0.62f, 0.04f)         // Amber (worker)
    };

Material CreateMaterial(Color color)
{
    Shader shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
    Material mat = new Material(shader);
    mat.color = color;
    mat.EnableKeyword("_EMISSION");
    mat.SetColor("_EmissionColor", color * 1.6f);
    return mat;
}

     int GetEffectiveCapacity(string nodeId)
     {
        int baseCap = nodeLookup[nodeId].capacity;
        int extraPods = nodeReplicas.ContainsKey(nodeId) ? nodeReplicas[nodeId].Count : 0;
        return baseCap * (1 + extraPods);
    }

    void EvaluateAutoscaling()
{
    foreach (var kvp in nodeLookup)
    {
        string id = kvp.Key;
        var cfg = kvp.Value.autoscale;
        if (cfg == null || cfg.max <= 1) continue;

        int currentPods = 1 + nodeReplicas[id].Count;
        int effectiveCap = GetEffectiveCapacity(id);
        float loadPct = (nodeLoad[id] / (float)Mathf.Max(effectiveCap, 1)) * 100f;

        // Scale UP with Cold-Start
        if (loadPct >= cfg.targetLoadPercent && currentPods < cfg.max && !isScalingUp[id])
        {
            StartCoroutine(ColdStartReplica(id, cfg.coldStartSeconds));
        }
        // Scale DOWN when idle
        else if (loadPct < 25f && currentPods > cfg.min && !isScalingUp[id])
        {
            var list = nodeReplicas[id];
            Destroy(list[list.Count - 1]);
            list.RemoveAt(list.Count - 1);
        }
    }
}

public async void SendBridgeCommand(string jsonPayload)
{
    if (websocket != null && websocket.State == NativeWebSocket.WebSocketState.Open)
    {
        await websocket.SendText(jsonPayload);
    }
    else
    {
        Debug.LogWarning("[YAMLFoundry] Bridge not connected; command skipped: " + jsonPayload);
    }
}

IEnumerator ColdStartReplica(string nodeId, float coldStartSec)
{
    isScalingUp[nodeId] = true;
    int slot = nodeReplicas[nodeId].Count + 1;

    GameObject pod = GameObject.CreatePrimitive(PrimitiveType.Cube);
    pod.name = $"Replica_{nodeId}_{slot}";
    pod.transform.SetParent(factoryRoot, false);
    Vector3 basePos = spawnedNodes[nodeId].transform.localPosition;
    pod.transform.localPosition = basePos + new Vector3(0f, 0f, -1.8f * slot);

    var mat = CreateMaterial(new Color(0.96f, 0.62f, 0.04f, 0.35f));
    pod.GetComponent<Renderer>().material = mat;

    // Animate vertical fill during cold start
    float elapsed = 0f;
    while (elapsed < coldStartSec)
    {
        elapsed += Time.deltaTime;
        float t = Mathf.Clamp01(elapsed / coldStartSec);
        pod.transform.localScale = new Vector3(1.1f, Mathf.Lerp(0.1f, 1.1f, t), 1.1f);
        yield return null;
    }

    pod.GetComponent<Renderer>().material = CreateMaterial(GetColorForType(nodeLookup[nodeId].type));
    nodeReplicas[nodeId].Add(pod);
    isScalingUp[nodeId] = false;
}

    private async void OnApplicationQuit()
    {
        if (websocket != null) await websocket.Close();
    }
}