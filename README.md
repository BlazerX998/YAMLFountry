# YAMLFoundry

**A real-time 3D GitOps digital twin and queuing simulation bridging VS Code, React, Unity 6, and AWS/Terraform over WebSockets.**

![Unity 6](https://img.shields.io/badge/Unity-6%20(URP)-000000?style=flat-square&logo=unity)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18%20%2B%20React%20Flow-61DAFB?style=flat-square&logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-WebSockets-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-AWS%20~%3E%206.0-7B42BC?style=flat-square&logo=terraform&logoColor=white)
![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg?style=flat-square)

> **YAMLFoundry** turns static infrastructure-as-code (`pipeline.yaml`) into a live, physical 3D factory. Edit node capacities, cache hit rates, or autoscaling rules in VS Code and watch request crates, HPA cold-start replicas, thermal bottlenecks, and HTTP 503 overflow drops react in real time—or plug the included `unity-sdk` into any external Unity 6 game as a zero-recompile live-balancing and QA stress-testing console.

<table>
  <tr>
    <th align="center">React Flow Command Center & Topology</th>
    <th align="center">Unity 6 3D Factory Stage & Telemetry HUD</th>
  </tr>
  <tr>
    <td align="center">
      <img src="https://github.com/BlazerX998/YAMLFountry/blob/main/Images/Screenshot%20(528).png?raw=true" alt="YAMLFoundry React Command Center" width="100%" />
    </td>
    <td align="center">
      <img src="https://github.com/BlazerX998/YAMLFountry/blob/main/Images/Screenshot%202026-12-07%20100645.png?raw=true" alt="YAMLFoundry Unity 6 3D Stage" width="100%" />
    </td>
  </tr>
</table>

---

## System Architecture

```text
┌─────────────────────────────┐         ┌──────────────────────────────────────┐
│      VS Code Workspace      │         │       React Command Center (:5173)   │
│  • pipeline.yaml (SoT)      │         │  • Interactive React Flow Graph      │
│  • Custom Live HUD Ext      │         │  • Live Throughput & SLA Sparklines  │
│  • Status Bar & CodeLens    │         │  • OpenTelemetry Trace Waterfall     │
└──────────────┬──────────────┘         └──────────────────┬───────────────────┘
               │ File Watcher (chokidar)                   │ WebSocket
               ▼                                           ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Node.js Real-Time Bridge (ws://0.0.0.0:8080)             │
│  • Topology Parser & Broadcaster   • Telemetry & Chaos Relay   • HTTP (:8081)│
└──────────────┬───────────────────────────────────────────┬───────────────────┘
               │ WebSocket                                 │ Opt-In SDK / IaC
               ▼                                           ▼
┌─────────────────────────────┐         ┌──────────────────────────────────────┐
│  Unity 6 3D Stage OR External│         │   AWS & Terraform Extension (Opt-In) │
│  Unity Game (unity-sdk)     │         │  • CloudWatch Metric Poller          │
│  • Auto-Centered Cyber-Deck │         │  • SNS / Alarm Chaos Webhook         │
│  • Left Telemetry/Chaos HUD │         │  • One-Click Terraform Generator     │
│  • Pooled Crate Physics     │         │  • LocalStack Ready (Zero Cloud Bill)│
└─────────────────────────────┘         └──────────────────────────────────────┘
```

---

## Core Engineering & Simulation Features

- **Zero-Recompile Live GitOps Sync:** Saving `pipeline.yaml` (or switching Git branches) in VS Code immediately reshapes 3D machines, conveyor edges, and capacity limits across both React and Unity without restarting or recompiling.
- **Queuing Theory & HPA Cold-Start Lag:** Request crates flow from ingress (`API Gateway`) through short-circuiting caches (`Redis Cache`) into compute workers (`Build Runner`). Crossing 80% load triggers Horizontal Pod Autoscaling, spawning wireframe replicas with a realistic **5-second cold-start delay**.
- **Backpressure, DLQs & Physical 503 Drops:** Under traffic spikes (`DDoS`, `Cache Flush`, `Zone Outage`, or `Memory Leak`), saturated machines glow crimson, divert overflow into a **Dead Letter Queue (DLQ)**, and physically eject rejected crates off the conveyor in red (**HTTP 503**), lowering your live SLA.
- **Interactive Unity 6 Telemetry & Chaos HUD:** Includes an auto-centered 3D stage camera, a docked left-side control panel with live plain-English state explanations, one-click Chaos triggers, a toggleable 3D visual color legend (`[H]`), and a glowing selection ring with an inline Node Inspector.
- **End-to-End OpenTelemetry Tracing:** Click **`Trace Crate`** to dispatch a golden crate across the 3D factory while populating a live span-latency waterfall in React.
- **SRE vs. FinOps Grading Engine:** Every unit of node capacity adds to your simulated cloud spend (`$/min`), challenging you to survive timed missions (`Start Mission` / `Stop`) without breaching `maxBudgetPerMin` or dropping below `targetSlaPercent`.
- **Custom VS Code Extension (`.vscode-ext`):** Streams live SLA and HTTP 503 metrics straight into the VS Code status bar and provides inline CodeLens buttons to restart individual nodes from the editor.

---

## Project Structure

```text
yamlfoundry/
├── bridge/                  # Node.js WebSocket server (:8080), file watcher & AWS HTTP API (:8081)
│   ├── server.js            # Bidirectional YAML sync, Git branch watcher & external game telemetry relay
│   ├── awsConnector.js      # Opt-in CloudWatch poller & Terraform exporter
│   └── .env.example
├── frontend/                # React + TypeScript + React Flow Observability Command Center (:5173)
├── unity/                   # Built-in Unity 6 (URP) 3D factory runtime scripts & HUD
├── unity-sdk/               # Drop-in C# SDK (YamlFoundryGameBridge.cs) for external Unity 6 games
├── .vscode-ext/             # Custom VS Code extension for live SLA status bar & node CodeLens
├── infra/                   # Reference & generated Terraform blueprints (main.tf, variables.tf, outputs.tf)
├── Images/                  # Project UI & Unity 3D screenshots
├── pipeline.yaml            # Declarative single-source-of-truth topology & scenario config
└── LICENSE                  # Apache License 2.0
```

---

## Quick Start (Built-In 3D DevOps Simulation)

### 1. Clone the Repository
```bash
git clone [https://github.com/BlazerX998/YAMLFountry.git](https://github.com/BlazerX998/YAMLFountry.git)
cd YAMLFountry
```

### 2. Start the Node.js Real-Time Bridge
```bash
cd bridge
npm install
npm start
```
*Starts the WebSocket server on `ws://0.0.0.0:8080`, watches `pipeline.yaml`, and starts the optional local HTTP API on `http://localhost:8081`.*

### 3. Start the React Command Center
Open a second terminal:
```bash
cd frontend
npm install
npm run dev
```
*Open `http://localhost:5173` in your browser.*

### 4. Launch the Unity 6 3D Stage
1. Open the Unity project in **Unity 6 (URP)** and verify **Edit → Project Settings → Player → Active Input Handling** is set to **Both**.
2. Ensure `Main Camera` has `FactoryCameraHUD.cs` attached and `FactoryDeck` has `FactoryStageBuilder.cs` attached.
3. Press **Play (▶)** in Unity, then click **`Start Mission`** in the React top bar to run a 60-second SRE evaluation (click **`Stop`** anytime to halt the timer early).

---

## Using YAMLFoundry to Test Other Unity 6 Games (`unity-sdk`)

Any external Unity 6 game can use YAMLFoundry as an external **live-balancing and QA stress-testing sidecar**. You **only open your own game in Unity**—YAMLFoundry's 3D factory project stays closed while its Node.js bridge and React web dashboard run on a second screen.

| Engine Pattern | Cloud / DevOps Mode (`pipeline.yaml`) | External Unity Game Mode (`unity-sdk`) |
| :--- | :--- | :--- |
| **Zero-Recompile Live Balancing** | Tune node capacity, cache hit rates, and autoscale limits live. | Tune wave spawn counts, drop rates, or cooldowns mid-play without C# recompiles. |
| **External QA Stress Console** | React Chaos buttons inject DDoS floods and zone outages. | React Chaos buttons trigger horde waves, resource drains, or lag spikes in your game. |
| **Runtime Frame & GC Telemetry** | Tracks simulated throughput (`crates/s`), latency, and 503 drops. | Streams real `ProfilerRecorder` FPS, `Main Thread` frame time (`ms`), and GC allocations to React. |

### Step-by-Step Integration for Another Unity Game

1. **Copy the SDK Script into Your Game:**
   Copy `unity-sdk/YamlFoundryGameBridge.cs` into your external Unity 6 project's `Assets/Scripts/` folder.
2. **Attach & Wire Your Existing Game Scripts:**
   - Keep your Player, Enemies, and levels inside your own Unity scene as usual.
   - Create an empty GameObject (e.g., `YamlFoundryBridge`), attach **`YamlFoundryGameBridge.cs`**, and drag your existing game managers into its Inspector **UnityEvent** slots:
     - **`On Balance Updated (Int32, Single)`:** Receives `(primaryCapacity, poolHitRate)` whenever you save `pipeline.yaml` or drag a node slider in React.
     - **`On Horde Surge Chaos` (`DDoS` button):** Link to your `EnemySpawner.SpawnWave()` to stress-test combat performance.
     - **`On Resource Drain Chaos` (`Cache Flush` button):** Link to `PlayerStats.DrainAmmoOrMana()` to test player recovery loops.
     - **`On Mechanic Disable Chaos` (`Zone Outage` button):** Link to `AbilityManager.DisablePrimarySkill()` to verify soft-lock safety.
     - **`On Lag Spike Chaos` (`Memory Leak` button):** Link to your latency/jitter simulator.
     - **`On Golden Trace Spawn` (`Trace Crate` button):** Link to a VIP/boss spawn event for targeted QA inspection.
3. **Start the Web Control Panel (`bridge` + `frontend`):**
   In the `YAMLFountry` folder, run `npm start` inside `bridge/` and `npm run dev` inside `frontend/`, then open `http://localhost:5173`.
4. **Press Play in Your Game & Test Live:**
   Press **Play (▶)** in your Unity game. `YamlFoundryGameBridge` connects to `ws://127.0.0.1:8080`, streams live FPS and frame latency to React's top telemetry bar, and reacts immediately to YAML edits and Chaos triggers.

---

## Unity 3D Controls & Interactive HUD

| Control / Input | Action |
| :--- | :--- |
| **Left-Side Control & Telemetry Dock** | Displays WebSocket bridge status, live crate count, plain-English state hints, Chaos triggers, and the clickable Node list |
| **`Right-Click + Drag` / `Scroll`** | Orbit and zoom camera around the auto-centered factory pivot |
| **`Middle-Click + Drag` / `WASD` / `Arrows`** | Pan camera smoothly across the cyber-deck platform |
| **`[1]` / `[2]` / `[R]`** | Switch between **Isometric**, **Top-Down Blueprint**, and **Centered Reset** camera views |
| **`0.5x` / `1x` / `2x` & `[Space]`** | Adjust simulation speed or pause/resume live crate movement |
| **`Left-Click` any 3D Machine (or Node List)** | Snaps a glowing cyan selection ring under the machine and opens the **Node Inspector** (`Restart Node`, `+10 Node Spike`, `Trip Circuit Breaker`) |
| **`[B]` / `+25 Traffic Burst`** | Injects a 25-crate traffic spike into the live pipeline |
| **`[F]` / `Flush Cache`** | Clears cache hit rate to force downstream compute backpressure |
| **`[T]` / `Trace Crate`** | Dispatches a golden OpenTelemetry-traced crate across the topology |
| **`[H]` / `Hide/Show Key`** | Toggles the bottom-right 3D visual color legend |

---

## Optional AWS & LocalStack Integration

AWS integration is **disabled by default** (`AWS_ENABLED=false`) so anyone can run the full simulation locally with zero credentials or cloud costs.

1. Copy `bridge/.env.example` to `bridge/.env` and set `AWS_ENABLED=true` (configured for LocalStack `http://localhost:4566` by default).
2. With `bridge/server.js` running, test Terraform generation (`API Gateway`, `ElastiCache`, `ECS`, `SQS DLQ`, `S3`) and CloudWatch/SNS alarm webhooks locally via PowerShell:

```powershell
# Export pipeline.yaml into LocalStack-ready Terraform (creates infra/main.tf)
Invoke-RestMethod -Method Post -Uri "http://localhost:8081/aws/export-terraform" `
  -ContentType "application/json" -Body '{"useLocalStack":true}'

# Simulate an AWS CloudWatch / SNS alarm triggering a DDoS wave in Unity
Invoke-RestMethod -Method Post -Uri "http://localhost:8081/webhook/aws" `
  -ContentType "application/json" -Body '{"AlarmName":"High5XXRate","chaosType":"DDOS"}'
```

---

## License

Licensed under the **Apache License, Version 2.0** (the "License"); you may not use this project except in compliance with the License. You may obtain a copy of the License at [LICENSE](./LICENSE) or [http://www.apache.org/licenses/LICENSE-2.0](http://www.apache.org/licenses/LICENSE-2.0).
