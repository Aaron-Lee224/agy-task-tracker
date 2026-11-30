<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="agy-task-tracker logo" />
  <h1>agy-task-tracker</h1>
  <p>
    <strong>Real-time Task Progress &amp; Thinking/Planning Visualizer for Google Antigravity (100% Zero Dependencies)</strong><br/>
    Replace opaque <code>Working...</code> waits with clear <strong>task progress</strong> and live <strong>thinking &amp; planning visibility</strong> — without noisy chat cards.
  </p>
  <p>
    <a href="./README.md">简体中文</a> · <strong>English</strong>
  </p>
</div>

---

## ✨ Why This Plugin?

When Antigravity executes file edits or shell commands, you can already see what actions run — the real black box is **thinking & planning**, where the UI often sits on a vague `Working` spinner.

**`agy-task-tracker v2.0`** focuses directly on what matters:
- **Live Thinking & Planning Feed with Language Switcher (`中文 / Orig / EN`)**: Shows a pulsing live thinking timer whenever the model is reasoning, every thinking/planning entry linked to **Planned actions →**, plus built-in cached translation (zero API key) with both global `中文 / Orig / EN` toggle and per-card original/translated comparison.
- **Clear Task Progress & Steps**: Syncs `update_steps` checklists and `update_focus` headlines with a live progress bar, or auto-infers 4 clean stages when no checklist is emitted.
- **Unified Color-Coded Native Chat Flow (`v2.2.1`)**: Uses Antigravity's native colored GitHub Alerts with distinct state icons (**🔵 Planning `[!NOTE]` `🧠` → 🟣 Executing `[!IMPORTANT]` `⚡` → 🟡 Waiting `[!WARNING]` `⏳` → 🟢 Done `[!TIP]` `✅` → 🔴 Error `[!CAUTION]` `❌`**) instead of the plain white `update_steps` box, backed by `scripts/step-stats.mjs` for 100% factual per-step duration and token usage (new input / cache read / output).
- **Cross-Window Enforcement & One-Click GitHub Auto-Update (`v2.8.0`)**: `PreInvocation` hook automatically detects long/unformatted sessions and injects concise reminders so colored chat progress blocks stay reliable across every window; plus a top-bar version pill for checking GitHub updates, one-click in-place upgrades with hot restart, and optional silent auto-update.
- **One-Click Full-Window Handoff Document (`Copy` / `Download .md`)**: Click **📋 Handoff** in the top bar to summarize *all* turns of the current conversation (original goal, turn-by-turn outcomes, modified files, key commands, and resume instructions) — ready to copy straight into a fresh Antigravity window or download as Markdown.
- **Color-Shifting Side Pane with Per-Step Token & Time Badges**: Hero card dynamically shifts gradient accent colors and state icons, and every thinking/planning entry displays exact `⏱ duration` and `🪙 in / cache / out` token pills.
- **Zero-Lag Lifecycle Telemetry**: Read-only `SessionStart`, `PreInvocation`, `PreToolUse`, `PostToolUse`, `PostInvocation`, and `Stop` hooks + optional **Operations** tab, child subagent monitor, multi-conversation switcher, and Light/Dark theme adaptation.
- **Zero Dependencies & Windows Non-ASCII Path Fix**: Pure Node.js with zero `npm install` needed; installer pins `node.exe` automatically on Windows so sidecars launch reliably under non-ASCII user profiles.

## 📦 Quick Install

Requirements: **Node.js >= 20** and **Google Antigravity**

```bash
git clone https://github.com/Aaron-Lee224/agy-task-tracker.git
cd agy-task-tracker
node scripts/install.mjs
```

The installer copies the plugin to `~/.gemini/config/plugins/task-tracker/` (and cleans up legacy v1.x MCP card files automatically). Antigravity discovers it live without a restart.

## 🧪 Development & Testing

```bash
# Run full test suite (thinking parser, lifecycle hooks, standalone HTTP sidecar)
node test/verify.mjs

# Preview the sidecar UI standalone in your browser
node sidecars/monitor/server.mjs --standalone

# Sync local changes to your Antigravity installation
node scripts/install.mjs
```

## 📄 License

Licensed under the [MIT License](./LICENSE). Contributions and PRs are welcome!
