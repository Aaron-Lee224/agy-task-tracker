<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="agy-task-tracker logo" />
  <h1>agy-task-tracker</h1>
  <p>
    <strong>Real-time Task Progress Visualizer Plugin for Google Antigravity</strong><br/>
    Say goodbye to vague <code>Working...</code> spinners — see live execution phases, step checklists, running tool timers, and operation timelines directly <strong>inline in chat</strong> and in the <strong>side pane</strong>.
  </p>
  <p>
    <a href="./README.md">简体中文</a> · <strong>English</strong>
  </p>
</div>

---

## ✨ Features

- **Automatic Per-Turn Inline Progress Card (MCP App)**
  - Self-contained HTML widget built with the official `@modelcontextprotocol/ext-apps` SDK (zero runtime dependencies).
  - Automatically renders a live, auto-refreshing progress card in the chat stream on every tool-using turn.
  - Completed turn cards automatically freeze into clean historical snapshots and stop background polling so they never waste resources or conflict with newer turns.
- **Native Chat Focus & Checklist Rules**
  - Ships a concise `rules/AGENTS.md` that ensures Antigravity consistently updates `update_focus` and `update_steps` at every phase transition.
- **Zero-Lag Lifecycle Telemetry (6 Hooks)**
  - Captures `SessionStart`, `PreInvocation`, `PreToolUse`, `PostToolUse`, `PostInvocation`, and `Stop` in real time.
  - Reports running commands/tools *before* they finish with live ticking elapsed timers, strictly read-only without overriding host permissions.
- **Persistent Side Pane Monitor (Sidecar UI)**
  - Full-featured dashboard with multi-conversation switching, timeline filtering (`All / Edits / Commands / Errors`), expandable tool details, and child subagent tracking.
  - Auto-adapts to Antigravity Light/Dark themes with one-click Chinese/English switching.
  - Installer automatically pins the absolute `node.exe` path on Windows to work around non-ASCII username issues in Antigravity's sidecar launcher.

## 📦 Quick Install

Requirements: **Node.js >= 20** and **Google Antigravity**

```bash
git clone https://github.com/Aaron-Lee224/agy-task-tracker.git
cd agy-task-tracker
node scripts/install.mjs
```

The installer copies the plugin to `~/.gemini/config/plugins/task-tracker/`. Antigravity discovers it automatically without a restart, and its hooks/tools become active on your next turn.

## 🧪 Development & Testing

```bash
# Run full test suite (lifecycle hooks, standalone HTTP sidecar, MCP App JSON-RPC)
node test/verify.mjs

# Preview the sidecar UI standalone in your browser
node sidecars/monitor/server.mjs --standalone

# Rebuild the bundled inline MCP App widget after editing ui-src/widget.js
npm install
npm run build:widget

# Sync local changes to your Antigravity installation
node scripts/install.mjs
```

## 📄 License

Licensed under the [MIT License](./LICENSE). Contributions and PRs are welcome!
