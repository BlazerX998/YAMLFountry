using System;
using System.Collections.Concurrent;
using System.Globalization;
using System.Net.WebSockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Events;

[Serializable]
public class BalanceConfigEvent : UnityEvent<int, float> { } // (primaryCapacity, poolHitRate)

public class YamlFoundryGameBridge : MonoBehaviour
{
    [Header("Bridge Connection")]
    public string serverUrl = "ws://127.0.0.1:8080";

    [Header("Live Balance Values (Updated on YAML Save / Slider Drag)")]
    public int primaryCapacity = 10;   // e.g., Max enemies per wave or weapon clip size
    public float poolHitRate = 0.65f;  // e.g., Drop chance, crit rate, or spawn multiplier

    [Header("Game Events (Wire in Unity Inspector)")]
    public BalanceConfigEvent onBalanceUpdated; // Passes (primaryCapacity, poolHitRate)
    public UnityEvent onHordeSurgeChaos;        // React "DDoS" button
    public UnityEvent onResourceDrainChaos;     // React "Cache Flush" button
    public UnityEvent onMechanicDisableChaos;   // React "Zone Outage" button
    public UnityEvent onLagSpikeChaos;          // React "Memory Leak" button
    public UnityEvent onGoldenTraceSpawn;       // React "Trace Crate" button (e.g., spawn VIP/Boss)

    private ClientWebSocket ws;
    private CancellationTokenSource cts;
    private readonly ConcurrentQueue<string> inbox = new ConcurrentQueue<string>();

    private ProfilerRecorder mainThreadRecorder;
    private ProfilerRecorder gcAllocRecorder;
    private float telemetryTimer;
    private float smoothFps = 60f;

    void OnEnable()
    {
        mainThreadRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread", 15);
        gcAllocRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame");
    }

    void OnDisable()
    {
        mainThreadRecorder.Dispose();
        gcAllocRecorder.Dispose();
        cts?.Cancel();
        ws?.Dispose();
    }

    async void Start()
    {
        cts = new CancellationTokenSource();
        ws = new ClientWebSocket();
        try
        {
            await ws.ConnectAsync(new Uri(serverUrl), cts.Token);
            Debug.Log("[YAMLFoundry SDK] Connected to ws://127.0.0.1:8080");
            _ = Task.Run(() => ReceiveLoop(cts.Token));
        }
        catch (Exception ex)
        {
            Debug.LogWarning($"[YAMLFoundry SDK] Bridge offline ({ex.Message}). Running standalone.");
        }
    }

    async Task ReceiveLoop(CancellationToken token)
    {
        var buffer = new byte[16384];
        while (ws.State == WebSocketState.Open && !token.IsCancellationRequested)
        {
            var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), token);
            if (result.MessageType == WebSocketMessageType.Close) break;
            inbox.Enqueue(Encoding.UTF8.GetString(buffer, 0, result.Count));
        }
    }

    void Update()
    {
        if (Time.unscaledDeltaTime > 0f)
            smoothFps = Mathf.Lerp(smoothFps, 1f / Time.unscaledDeltaTime, 0.1f);

        while (inbox.TryDequeue(out string json))
        {
            if (json.Contains("\"PIPELINE_UPDATE\""))
            {
                ParseAndApplyBalance(json);
            }
            else if (json.Contains("\"DDOS\""))
            {
                onHordeSurgeChaos?.Invoke();
            }
            else if (json.Contains("\"CACHE_FLUSH\""))
            {
                onResourceDrainChaos?.Invoke();
            }
            else if (json.Contains("\"ZONE_OUTAGE\""))
            {
                onMechanicDisableChaos?.Invoke();
            }
            else if (json.Contains("\"MEMORY_LEAK\""))
            {
                onLagSpikeChaos?.Invoke();
            }
            else if (json.Contains("\"TRACE_REQUEST\""))
            {
                onGoldenTraceSpawn?.Invoke();
            }
        }

        telemetryTimer += Time.deltaTime;
        if (telemetryTimer >= 0.5f && ws != null && ws.State == WebSocketState.Open)
        {
            telemetryTimer = 0f;
            SendGameTelemetry();
        }
    }

    void ParseAndApplyBalance(string json)
    {
        // Extracts worker/first-node capacity and cache hitRate without external JSON libraries
        var capMatch = Regex.Match(json, "\"type\":\"worker\"[^}]*\"capacity\":(\\d+)");
        if (!capMatch.Success)
            capMatch = Regex.Match(json, "\"capacity\":(\\d+)");

        if (capMatch.Success && int.TryParse(capMatch.Groups[1].Value, out int parsedCap))
            primaryCapacity = parsedCap;

        var rateMatch = Regex.Match(json, "\"hitRate\":([0-9.]+)");
        if (rateMatch.Success && float.TryParse(rateMatch.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out float parsedRate))
            poolHitRate = parsedRate;

        onBalanceUpdated?.Invoke(primaryCapacity, poolHitRate);
    }

    async void SendGameTelemetry()
    {
        float frameMs = mainThreadRecorder.Valid ? mainThreadRecorder.LastValue * 1e-6f : (1000f / Mathf.Max(1f, smoothFps));
        float gcKb = gcAllocRecorder.Valid ? gcAllocRecorder.LastValue / 1024f : 0f;
        float fpsHealth = Mathf.Clamp((smoothFps / 60f) * 100f, 0f, 100f);
        int frameDrops = smoothFps < 50f ? Mathf.RoundToInt(60f - smoothFps) : 0;

        string payload = $"{{\"type\":\"TELEMETRY_UPDATE\",\"telemetry\":{{" +
                         $"\"throughput\":{smoothFps:F1}," +
                         $"\"activeCrates\":{Mathf.RoundToInt(gcKb)}," +
                         $"\"droppedCrates\":{frameDrops}," +
                         $"\"slaPercent\":{fpsHealth:F1}," +
                         $"\"avgLatencyMs\":{frameMs:F1}," +
                         $"\"bottleneckNode\":\"{(frameMs > 16.6f ? "MainThread" : "None")}\"" +
                         $"}}}}";

        byte[] bytes = Encoding.UTF8.GetBytes(payload);
        await ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, cts.Token);
    }
}