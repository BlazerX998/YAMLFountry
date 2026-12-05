const vscode = require("vscode");
const WebSocket = require("ws");

function activate(context) {
  let ws;
  let currentBottleneck = "None";

  // 1. Live Status Bar Telemetry
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "yamlforge.openDashboard";
  statusBar.text = "$(pulse) YAMLForge: Connecting...";
  statusBar.tooltip = "Click to open YAMLForge Dashboard inside VS Code";
  statusBar.show();

  // 2. Red Line Highlight for Overloaded Nodes
  const overloadDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: "rgba(239, 68, 68, 0.22)",
    isWholeLine: true,
    overviewRulerColor: "#ef4444",
    overviewRulerLane: vscode.OverviewRulerLane.Right
  });

  function highlightBottleneck() {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !editor.document.fileName.endsWith("pipeline.yaml")) return;

    const ranges = [];
    if (currentBottleneck !== "None") {
      const lines = editor.document.getText().split("\n");
      lines.forEach((line, i) => {
        if (line.includes(currentBottleneck)) {
          ranges.push(new vscode.Range(i, 0, i, line.length));
        }
      });
    }
    editor.setDecorations(overloadDecoration, ranges);
  }

  // 3. Inline CodeLens above every `- id:` in pipeline.yaml
  const codeLensProvider = {
    provideCodeLenses(document) {
      if (!document.fileName.endsWith("pipeline.yaml")) return [];
      const lenses = [];
      const lines = document.getText().split("\n");

      lines.forEach((line, i) => {
        const match = line.match(/^\s*-\s*id:\s*([\w-]+)/);
        if (match) {
          const nodeId = match[1];
          const range = new vscode.Range(i, 0, i, line.length);
          lenses.push(
            new vscode.CodeLens(range, {
              title: "↻ Restart Node",
              command: "yamlforge.restartNode",
              arguments: [nodeId]
            })
          );
        }
      });
      return lenses;
    }
  };

  // Connect to Bridge WebSocket
  function connect() {
    ws = new WebSocket("ws://localhost:8080");
    ws.on("open", () => {
      statusBar.text = "$(check) YAMLForge: LIVE";
      statusBar.backgroundColor = undefined;
    });
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "TELEMETRY_UPDATE" && msg.telemetry) {
        const t = msg.telemetry;
        currentBottleneck = t.bottleneckNode || "None";
        statusBar.text = `$(pulse) SLA ${t.slaPercent.toFixed(1)}% | ${t.throughput.toFixed(1)}/s | 503s: ${t.droppedCrates}`;
        statusBar.backgroundColor =
          t.slaPercent < 98
            ? new vscode.ThemeColor("statusBarItem.errorBackground")
            : undefined;
        highlightBottleneck();
      }
    });
    ws.on("close", () => {
      statusBar.text = "$(plug) YAMLForge: Offline";
      setTimeout(connect, 3000);
    });
  }
  connect();

  // Commands
  const openCmd = vscode.commands.registerCommand("yamlforge.openDashboard", () => {
    vscode.commands.executeCommand("simpleBrowser.show", "http://localhost:5173");
  });

  const restartCmd = vscode.commands.registerCommand("yamlforge.restartNode", (nodeId) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "RESTART_NODE", nodeId }));
      vscode.window.showInformationMessage(`YAMLForge: Restarted ${nodeId}`);
    }
  });

  context.subscriptions.push(
    statusBar,
    overloadDecoration,
    openCmd,
    restartCmd,
    vscode.languages.registerCodeLensProvider({ language: "yaml" }, codeLensProvider),
    vscode.window.onDidChangeActiveTextEditor(highlightBottleneck)
  );
}

function deactivate() {}
module.exports = { activate, deactivate };