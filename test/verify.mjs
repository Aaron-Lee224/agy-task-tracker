import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyHookEvent } from "../hooks/progress-hook.mjs";
import { getProgressPayload } from "../lib/progress-aggregator.mjs";
import { handleRpcMessage, MCP_APP_MIME_TYPE, MCP_APP_RESOURCE_URI } from "../mcp/server.mjs";
import { createStandaloneServer } from "../sidecars/monitor/server.mjs";

const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-tt-test-"));
process.env.AGY_TASK_TRACKER_STATE_DIR = tmpStateDir;

const convId = "test-conv-1234-5678";
const t0 = Date.now() - 5000;

// 1. SessionStart
applyHookEvent({ conversationId: convId, modelName: "gemini-4-neon-high", cwd: "d:/demo" }, "SessionStart", t0);

// 2. PreInvocation -> thinking
let st = applyHookEvent(
  { conversationId: convId, invocationNum: 1, lastUserInput: "开发一个任务进度显示插件" },
  "PreInvocation",
  t0 + 200
);
assert.equal(st.phase, "thinking");

// 3. PreToolUse update_steps & update_focus
applyHookEvent(
  {
    conversationId: convId,
    toolCall: {
      id: "call_steps",
      name: "update_steps",
      args: {
        steps: [
          { title: "分析插件架构", status: "done" },
          { title: "实现进度面板", status: "in_progress" },
          { title: "安装并验证", status: "pending" }
        ]
      }
    }
  },
  "PreToolUse",
  t0 + 400
);
applyHookEvent(
  {
    conversationId: convId,
    toolCall: { id: "call_focus", name: "update_focus", args: { focus: "正在编写实时进度 UI" } }
  },
  "PreToolUse",
  t0 + 450
);

// 4. PreToolUse run_command -> running_tool
st = applyHookEvent(
  {
    conversationId: convId,
    stepIdx: 3,
    toolCall: {
      id: "call_cmd_1",
      name: "run_command",
      args: { CommandLine: "npm test", toolSummary: "运行单元测试" }
    }
  },
  "PreToolUse",
  t0 + 600
);
assert.equal(st.phase, "running_tool");
assert.equal(Object.keys(st.activeTools).length, 1);

// Verify live snapshot while tool is still running
let payload = getProgressPayload(convId, "", t0 + 2600);
assert.equal(payload.snapshot.phase, "running_tool");
assert.equal(payload.snapshot.activeTools.length, 1);
assert.equal(payload.snapshot.activeTools[0].zh, "执行命令: 运行单元测试");
assert.equal(payload.snapshot.steps.length, 3);
assert.equal(payload.snapshot.focus, "正在编写实时进度 UI");

// 5. PostToolUse -> back to thinking
st = applyHookEvent(
  {
    conversationId: convId,
    stepIdx: 3,
    toolCall: { id: "call_cmd_1", name: "run_command" }
  },
  "PostToolUse",
  t0 + 3000
);
assert.equal(st.phase, "thinking");
assert.equal(Object.keys(st.activeTools).length, 0);
assert.equal(st.events[0].status, "done");
assert.equal(st.events[0].durationMs, 2400);

// 6. Stop -> done
st = applyHookEvent(
  { conversationId: convId, terminationReason: "NO_TOOL_CALL" },
  "Stop",
  t0 + 4000
);
assert.equal(st.phase, "done");

// 7. Verify standalone HTTP server responds cleanly for UI + API
const server = createStandaloneServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
try {
  const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.ok(html.includes("任务进度"));

  const cssRes = await fetch(`http://127.0.0.1:${port}/styles.css`);
  assert.equal(cssRes.status, 200);

  const jsRes = await fetch(`http://127.0.0.1:${port}/app.js`);
  assert.equal(jsRes.status, 200);

  const apiRes = await fetch(`http://127.0.0.1:${port}/api/progress`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: convId })
  });
  assert.equal(apiRes.status, 200);
  const apiJson = await apiRes.json();
  assert.equal(apiJson.snapshot.phase, "done");
  assert.equal(apiJson.snapshot.timeline.length, 1);

  // 8. Verify MCP App stdio JSON-RPC handlers
  const initResp = handleRpcMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.ok(initResp.result.capabilities.resources);
  const toolsResp = handleRpcMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(toolsResp.result.tools.length, 2);
  assert.equal(toolsResp.result.tools[0]._meta.ui.resourceUri, MCP_APP_RESOURCE_URI);
  const resRead = handleRpcMessage({ jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: MCP_APP_RESOURCE_URI } });
  assert.equal(resRead.result.contents[0].mimeType, MCP_APP_MIME_TYPE);
  assert.ok(resRead.result.contents[0].text.includes("实时任务进度"));
  const callResp = handleRpcMessage({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "show_progress_card", arguments: { conversationId: convId, title: "测试进度卡片" } }
  });
  assert.equal(callResp.result.structuredContent.snapshot.phase, "done");
  assert.equal(callResp.result.structuredContent.customTitle, "测试进度卡片");
} finally {
  server.close();
  fs.rmSync(tmpStateDir, { recursive: true, force: true });
}

console.log("ALL TESTS PASSED!");
