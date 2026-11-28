import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const result = await build({
  entryPoints: [path.join(__dirname, "widget.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020"],
  write: false
});

const bundledJs = result.outputFiles[0].text.replace(/<\/script>/gi, "<\\/script>");

const css = `
:root {
  --bg-1: var(--color-background-primary, #ffffff);
  --bg-2: var(--color-background-secondary, #f5f7fa);
  --fg-1: var(--color-text-primary, #171923);
  --fg-2: var(--color-text-secondary, #5a6475);
  --bd: var(--color-border-primary, rgba(15, 23, 42, 0.12));
  --accent: var(--color-text-info, #2563eb);
  --accent-bg: var(--color-background-info, rgba(37, 99, 235, 0.12));
  --ok: var(--color-text-success, #16a34a);
  --ok-bg: var(--color-background-success, rgba(22, 163, 74, 0.12));
  --warn: var(--color-text-warning, #d97706);
  --warn-bg: var(--color-background-warning, rgba(217, 119, 6, 0.14));
  --err: var(--color-text-danger, #dc2626);
  --err-bg: var(--color-background-danger, rgba(220, 38, 38, 0.14));
  --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  background: var(--bg-1);
  color: var(--fg-1);
  font-family: var(--font);
  font-size: 13px;
  line-height: 1.45;
}
.hidden { display: none !important; }
.w-card {
  padding: 12px 14px;
  border-left: 3px solid var(--fg-2);
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.w-card.is-thinking { border-left-color: var(--accent); }
.w-card.is-running { border-left-color: var(--warn); }
.w-card.is-done { border-left-color: var(--ok); }
.w-card.is-error { border-left-color: var(--err); }
.w-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.w-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.w-title { font-size: 13px; font-weight: 650; }
.w-phase {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: var(--bg-2);
  color: var(--fg-2);
}
.is-thinking .w-phase { background: var(--accent-bg); color: var(--accent); }
.is-running .w-phase { background: var(--warn-bg); color: var(--warn); }
.is-done .w-phase { background: var(--ok-bg); color: var(--ok); }
.is-error .w-phase { background: var(--err-bg); color: var(--err); }
.w-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.is-thinking .w-dot, .is-running .w-dot { animation: pulse 1.1s infinite; }
.w-head-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.w-timer {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.w-btn {
  border: 1px solid var(--bd);
  background: var(--bg-2);
  color: var(--fg-2);
  border-radius: 6px;
  padding: 2px 7px;
  font-size: 11px;
  cursor: pointer;
}
.w-btn:hover { color: var(--fg-1); border-color: var(--accent); }
.w-btn.is-on { color: var(--ok); }
.w-headline {
  font-size: 13.5px;
  font-weight: 600;
  word-break: break-word;
}
.w-active-box { display: flex; flex-direction: column; gap: 5px; }
.w-active-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--warn-bg);
  font-size: 12px;
}
.w-spin {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(217, 119, 6, 0.3);
  border-top-color: var(--warn);
  border-radius: 50%;
  animation: spin 0.75s linear infinite;
  flex-shrink: 0;
}
.w-active-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.w-active-dur {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--warn);
  flex-shrink: 0;
}
.w-steps-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  color: var(--fg-2);
  margin-bottom: 5px;
}
.w-progress-track {
  height: 5px;
  border-radius: 999px;
  background: var(--bg-2);
  overflow: hidden;
  margin-bottom: 7px;
}
.w-progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 999px;
  transition: width 0.3s ease;
}
.w-progress-fill.is-done { background: var(--ok); }
.w-steps-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.w-step {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  padding: 3px 6px;
  border-radius: 6px;
}
.w-step.is-in_progress { background: var(--accent-bg); font-weight: 600; }
.w-step.is-done { color: var(--fg-2); }
.w-step-dot {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  flex-shrink: 0;
}
.w-step-dot.is-done { background: var(--ok-bg); color: var(--ok); }
.w-step-dot.is-in_progress { background: var(--accent); color: #fff; }
.w-step-dot.is-pending { border: 1.5px solid var(--bd); color: var(--fg-2); }
.w-step-dot.is-failed { background: var(--err); color: #fff; }
.w-tl-list { display: flex; flex-direction: column; gap: 4px; }
.w-tl-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 7px;
  border-radius: 6px;
  background: var(--bg-2);
  font-size: 11.5px;
}
.w-tl-row.is-running { background: var(--warn-bg); }
.w-tl-row.is-error { background: var(--err-bg); color: var(--err); }
.w-tl-cat {
  font-size: 10px;
  font-weight: 650;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-1);
  color: var(--fg-2);
  flex-shrink: 0;
}
.w-tl-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.w-tl-dur {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--fg-2);
  flex-shrink: 0;
}
.w-tl-more {
  margin-top: 5px;
  background: transparent;
  border: none;
  color: var(--accent);
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}
.w-foot {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-2);
  padding-top: 6px;
  border-top: 1px solid var(--bd);
}
@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
@keyframes spin { to { transform: rotate(360deg); } }
`.trim();

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>实时任务进度卡片</title>
<style>${css}</style>
</head>
<body>
<div id="card-root" class="w-card is-idle">
  <div class="w-head">
    <div class="w-head-left">
      <span id="w-title" class="w-title">实时任务进度</span>
      <span class="w-phase"><span class="w-dot"></span><span id="w-phase-label">初始化中</span></span>
    </div>
    <div class="w-head-right">
      <span id="w-timer" class="w-timer">00:00</span>
      <button id="w-live-btn" type="button" class="w-btn is-on">● 实时刷新</button>
      <button id="w-refresh-btn" type="button" class="w-btn" title="立即刷新">↻</button>
    </div>
  </div>
  <div id="w-headline" class="w-headline">正在读取当前任务状态…</div>
  <div id="w-active-box" class="w-active-box hidden"></div>
  <div id="w-steps-wrap" class="hidden">
    <div class="w-steps-head">
      <span>任务阶段进度</span>
      <span id="w-progress-text" class="w-timer">0/0</span>
    </div>
    <div class="w-progress-track"><div id="w-progress-fill" class="w-progress-fill" style="width:0%"></div></div>
    <ol id="w-steps-list" class="w-steps-list"></ol>
  </div>
  <div id="w-tl-wrap" class="hidden">
    <div id="w-tl-list" class="w-tl-list"></div>
    <button id="w-tl-more" type="button" class="w-tl-more hidden"></button>
  </div>
  <div id="w-metrics" class="w-foot">等待数据…</div>
</div>
<script>${bundledJs}</script>
</body>
</html>
`;

const outPath = path.join(ROOT, "mcp", "widget.html");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html, "utf8");
console.log(`Built self-contained MCP App widget: ${outPath} (${Buffer.byteLength(html, "utf8")} bytes)`);
