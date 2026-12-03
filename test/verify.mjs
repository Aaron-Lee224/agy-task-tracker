import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { applyHookEvent } from "../hooks/progress-hook.mjs";
import { getProgressPayload } from "../lib/progress-aggregator.mjs";
import { parseTranscriptFile } from "../lib/transcript-parser.mjs";
import { detectTextLang, translateText } from "../lib/translator.mjs";
import { compareSemver, createPluginUpdateManager, extractTarGzFiles } from "../lib/updater.mjs";
import { createStandaloneServer } from "../sidecars/monitor/server.mjs";

const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-tt-test-"));
process.env.AGY_TASK_TRACKER_STATE_DIR = tmpStateDir;

const convId = "test-conv-1234-5678";
const t0 = Date.now() - 5000;

// Create a synthetic transcript.jsonl to test Thinking & Planning extraction
const fakeTxPath = path.join(tmpStateDir, "transcript.jsonl");
const txLines = [
  JSON.stringify({
    step_index: 0,
    type: "USER_INPUT",
    status: "DONE",
    created_at: new Date(t0).toISOString(),
    content: "<USER_REQUEST>\n排查登录超时并优化缓存\n</USER_REQUEST>"
  }),
  JSON.stringify({
    step_index: 1,
    type: "PLANNER_RESPONSE",
    status: "DONE",
    created_at: new Date(t0 + 500).toISOString(),
    model: "gemini-4-neon-high",
    input_tokens: 1200,
    cache_read_tokens: 18000,
    output_tokens: 320,
    thinking:
      "**定位登录超时原因**\n\n先检查 auth 中间件里的 Redis 连接超时设置，确认是否因为连接池耗尽导致阻塞。",
    tool_calls: [
      { name: "update_focus", args: { focus: '"正在排查 auth 中间件超时配置"' } },
      { name: "read_file", args: { Path: '"d:/demo/src/auth.js"' } }
    ]
  }),
  JSON.stringify({
    step_index: 2,
    type: "GENERIC",
    status: "DONE",
    created_at: new Date(t0 + 700).toISOString(),
    content: "OK"
  }),
  JSON.stringify({
    step_index: 3,
    type: "GENERIC",
    status: "DONE",
    created_at: new Date(t0 + 900).toISOString(),
    content: "file content..."
  }),
  JSON.stringify({
    step_index: 4,
    type: "PLANNER_RESPONSE",
    status: "DONE",
    created_at: new Date(t0 + 1500).toISOString(),
    model: "gemini-4-neon-high",
    input_tokens: 1500,
    cache_read_tokens: 19200,
    output_tokens: 410,
    thinking: "已确认是超时阈值设为 30s 导致重试积压，接下来调整为 3s 并补充单元测试。",
    tool_calls: [
      { name: "edit_file", args: { Path: '"d:/demo/src/auth.js"' } },
      { name: "run_command", args: { CommandLine: '"npm test"', toolSummary: '"运行认证单元测试"' } }
    ]
  })
];
fs.writeFileSync(fakeTxPath, txLines.join("\n") + "\n", "utf8");

// 1. Verify transcript parser extracts full thinking & planning stream + per-step tokens & duration
const parsedTx = parseTranscriptFile(fakeTxPath);
assert.equal(parsedTx.thinkingEntries.length, 2);
assert.equal(parsedTx.thinkingEntries[0].heading, "定位登录超时原因");
assert.equal(parsedTx.thinkingEntries[0].nextActions.length, 1);
assert.equal(parsedTx.thinkingEntries[0].nextActions[0].zh, "读取文件 auth.js");
assert.equal(parsedTx.thinkingEntries[0].tokens.input, 1200);
assert.equal(parsedTx.thinkingEntries[0].tokens.cacheRead, 18000);
assert.equal(parsedTx.thinkingEntries[0].tokens.output, 320);
assert.ok(parsedTx.thinkingEntries[0].durationMs > 0);
assert.equal(parsedTx.thinkingEntries[1].nextActions.length, 2);
assert.equal(parsedTx.thinkingEntries[1].tokens.output, 410);
assert.equal(parsedTx.metrics.inputTokens, 20700);
assert.equal(parsedTx.metrics.turnOutputTokens, 730);
assert.equal(parsedTx.focusMilestones.length, 1);
assert.equal(parsedTx.focusMilestones[0].title, "正在排查 auth 中间件超时配置");

// 1b. Regression test: steps from a PREVIOUS turn must NOT bleed into a NEW turn
const multiTurnTxPath = path.join(tmpStateDir, "multi-turn.jsonl");
fs.writeFileSync(
  multiTurnTxPath,
  [
    JSON.stringify({ step_index: 0, type: "USER_INPUT", status: "DONE", created_at: new Date(t0).toISOString(), content: "第一轮任务" }),
    JSON.stringify({
      step_index: 1,
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: new Date(t0 + 100).toISOString(),
      tool_calls: [{ name: "update_steps", args: { steps: [{ title: "旧轮次步骤A", status: "done" }] } }]
    }),
    JSON.stringify({ step_index: 2, type: "USER_INPUT", status: "DONE", created_at: new Date(t0 + 1000).toISOString(), content: "第二轮新任务" }),
    JSON.stringify({
      step_index: 3,
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: new Date(t0 + 1200).toISOString(),
      tool_calls: [{ name: "update_focus", args: { focus: '"【思考规划】正在分析第二轮任务"' } }]
    })
  ].join("\n") + "\n",
  "utf8"
);
const parsedMulti = parseTranscriptFile(multiTurnTxPath);
assert.equal(parsedMulti.steps.length, 0);
assert.equal(parsedMulti.focusMilestones.length, 1);
assert.equal(parsedMulti.focusMilestones[0].title, "【思考规划】正在分析第二轮任务");

// 1c. Verify thinking-content translator language detection and caching (offline-safe mock)
assert.equal(detectTextLang("Initial assumption assumed control over the UI pill."), "en");
assert.equal(detectTextLang("当前正在排查登录超时问题并准备修复。"), "zh");
let callCount = 0;
const mockTranslator = async (txt, lang) => {
  callCount += 1;
  return { text: `[${lang}] ${txt}`, provider: "mock" };
};
const tr1 = await translateText("Hello reasoning world", "zh", { customTranslator: mockTranslator });
assert.equal(tr1.ok, true);
assert.equal(tr1.translated, true);
assert.equal(tr1.cached, false);
assert.equal(tr1.text, "[zh] Hello reasoning world");
const tr2 = await translateText("Hello reasoning world", "zh", { customTranslator: mockTranslator });
assert.equal(tr2.ok, true);
assert.equal(tr2.cached, true);
assert.equal(callCount, 1);
const trSame = await translateText("已经是中文内容，无需重复翻译", "zh", { customTranslator: mockTranslator });
assert.equal(trSame.translated, false);
assert.equal(callCount, 1);

// 2. Verify lifecycle hooks + transcript fusion
applyHookEvent(
  { conversationId: convId, modelName: "gemini-4-neon-high", cwd: "d:/demo", transcriptPath: fakeTxPath },
  "SessionStart",
  t0
);

let st = applyHookEvent(
  { conversationId: convId, invocationNum: 1, lastUserInput: "排查登录超时并优化缓存", transcriptPath: fakeTxPath },
  "PreInvocation",
  t0 + 200
).state;
assert.equal(st.phase, "thinking");

applyHookEvent(
  {
    conversationId: convId,
    toolCall: {
      id: "call_steps",
      name: "update_steps",
      args: {
        steps: [
          { title: "定位超时根因", status: "done" },
          { title: "修改超时与重试策略", status: "in_progress" },
          { title: "运行单元测试验证", status: "pending" }
        ]
      }
    }
  },
  "PreToolUse",
  t0 + 400
);

st = applyHookEvent(
  {
    conversationId: convId,
    stepIdx: 5,
    toolCall: {
      id: "call_cmd_1",
      name: "run_command",
      args: { CommandLine: "npm test", toolSummary: "运行认证单元测试" }
    }
  },
  "PreToolUse",
  t0 + 600
).state;
assert.equal(st.phase, "running_tool");

let payload = getProgressPayload(convId, "", t0 + 2600);
assert.equal(payload.snapshot.phase, "running_tool");
assert.equal(payload.snapshot.activeTools.length, 1);
assert.equal(payload.snapshot.thinkingEntries.length, 2);
assert.equal(payload.snapshot.steps.length, 3);

st = applyHookEvent(
  { conversationId: convId, stepIdx: 5, toolCall: { id: "call_cmd_1", name: "run_command" } },
  "PostToolUse",
  t0 + 3000
).state;
assert.equal(st.phase, "thinking");

st = applyHookEvent(
  { conversationId: convId, terminationReason: "NO_TOOL_CALL" },
  "Stop",
  t0 + 4000
).state;
assert.equal(st.phase, "done");

// 2c. Verify PreInvocation remains completely silent (no noisy injectSteps UI box in chat)
const longConvId = "long-other-conv-9999";
const longRes0 = applyHookEvent(
  { conversationId: longConvId, invocationNum: 0, initialNumSteps: 120, lastUserInput: "解释模块原理" },
  "PreInvocation",
  t0 + 5000
);
assert.equal(longRes0.hookOutput.trim(), "{}");
assert.equal(longRes0.state.phase, "thinking");

// 2b. Regression test: when a NEW turn starts via PreInvocation BEFORE transcript.jsonl flushes,
// aggregator must IMMEDIATELY clear previous turn's completed steps/thinking (zero stale bleed!)
// and append-only event log must preserve parallel PreToolUse calls without clobbering.
applyHookEvent(
  { conversationId: convId, invocationNum: 0, lastUserInput: "全新的下一轮任务", transcriptPath: fakeTxPath },
  "PreInvocation",
  t0 + 10000
);
const freshTurnPayload = getProgressPayload(convId, "", t0 + 10500);
assert.equal(freshTurnPayload.snapshot.phase, "thinking");
assert.equal(freshTurnPayload.snapshot.thinkingEntries.length, 0);
assert.equal(freshTurnPayload.snapshot.timeline.length, 0);
// Must NOT bleed the old 3/3 completed update_steps checklist!
assert.ok(freshTurnPayload.snapshot.steps.every((s) => s.titleZh !== "定位超时根因"));

// Simulate parallel PreToolUse calls (update_focus with 阶段 k/N + edit_file) and verify 1:1 stage alignment
applyHookEvent(
  { conversationId: convId, toolCall: { id: "par_1", name: "update_focus", args: { focus: "【阶段 1/3 · 执行推进】并发测试阶段" } } },
  "PreToolUse",
  t0 + 10600
);
applyHookEvent(
  {
    conversationId: convId,
    toolCall: {
      id: "par_2",
      name: "edit_file",
      args: {
        Path: "d:/demo/a.js",
        Target: "const timeout = 30000;\nexport default timeout;",
        Replacement: "const timeout = 3000;\nconst retries = 2;\nexport default timeout;"
      }
    }
  },
  "PreToolUse",
  t0 + 10601
);
const parPayload = getProgressPayload(convId, "", t0 + 10800);
assert.equal(parPayload.snapshot.focus, "【阶段 1/3 · 执行推进】并发测试阶段");
assert.equal(parPayload.snapshot.steps.length, 3);
assert.equal(parPayload.snapshot.steps[0].status, "in_progress");
assert.equal(parPayload.snapshot.steps[1].status, "pending");
assert.equal(parPayload.snapshot.steps[2].status, "pending");
assert.equal(parPayload.snapshot.activeTools.length, 1);
assert.equal(parPayload.snapshot.timeline[0].change.kind, "diff");
assert.equal(parPayload.snapshot.timeline[0].change.added, 2);
assert.equal(parPayload.snapshot.timeline[0].change.removed, 1);

applyHookEvent(
  { conversationId: convId, toolCall: { id: "par_3", name: "update_focus", args: { focus: "【阶段 2/3 · 验证】运行校验" } } },
  "PreToolUse",
  t0 + 10900
);
const parPayload2 = getProgressPayload(convId, "", t0 + 10950);
assert.equal(parPayload2.snapshot.steps[0].status, "done");
assert.equal(parPayload2.snapshot.steps[1].status, "in_progress");
assert.equal(parPayload2.snapshot.steps[2].status, "pending");

// Restore done state on convId before standalone HTTP check
applyHookEvent({ conversationId: convId, stepIdx: 6, toolCall: { id: "par_2", name: "edit_file" } }, "PostToolUse", t0 + 11000);
applyHookEvent({ conversationId: convId, terminationReason: "NO_TOOL_CALL" }, "Stop", t0 + 11200);

// 3. Verify standalone HTTP sidecar server responds cleanly for UI + API
const server = createStandaloneServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
try {
  const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.ok(html.includes("思考与规划"));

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
  assert.equal(apiJson.snapshot.thinkingEntries.length, 0);
  assert.equal(apiJson.snapshot.steps.length, 3);
  assert.equal(apiJson.snapshot.steps[0].titleZh, "【阶段 1/3 · 执行推进】并发测试阶段");
  assert.equal(apiJson.snapshot.steps[0].status, "done");
  assert.equal(apiJson.snapshot.steps[2].status, "done");
  assert.equal(apiJson.snapshot.timeline.length, 1);

  // 4. Verify Handoff Document API builds structured markdown across turns
  const hoRes = await fetch(`http://127.0.0.1:${port}/api/handoff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: convId, lang: "zh" })
  });
  assert.equal(hoRes.status, 200);
  const hoJson = await hoRes.json();
  assert.equal(hoJson.ok, true);
  assert.ok(hoJson.filename.endsWith(".md"));
  assert.ok(hoJson.markdown.includes("任务交接文档"));
  assert.ok(hoJson.markdown.includes("排查登录超时并优化缓存"));
  assert.ok(hoJson.markdown.includes("auth.js"));
  assert.ok(hoJson.stats.turns >= 1);

  // 5. Verify GitHub Updater (SemVer, pure-Node tar.gz extraction, check + install + /api/update/*)
  assert.equal(compareSemver("2.8.0", "2.7.1"), 1);
  assert.equal(compareSemver("2.8.0", "2.8.0"), 0);
  assert.equal(compareSemver("2.7.9", "2.8.0"), -1);

  function buildSyntheticTarGz(fileMap) {
    const chunks = [];
    for (const [name, content] of Object.entries(fileMap)) {
      const data = Buffer.from(content, "utf8");
      const hdr = Buffer.alloc(512, 0);
      hdr.write(name, 0, Math.min(name.length, 100), "utf8");
      hdr.write("0000644\0", 100, 8, "utf8");
      hdr.write("0000000\0", 108, 8, "utf8");
      hdr.write("0000000\0", 116, 8, "utf8");
      hdr.write(data.length.toString(8).padStart(11, "0") + "\0", 124, 12, "utf8");
      hdr.write("00000000000\0", 136, 12, "utf8");
      hdr.fill(" ", 148, 156);
      hdr.write("0", 156, 1, "utf8");
      hdr.write("ustar\0", 257, 6, "utf8");
      hdr.write("00", 263, 2, "utf8");
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += hdr[i];
      hdr.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "utf8");
      chunks.push(hdr);
      chunks.push(data);
      const rem = data.length % 512;
      if (rem !== 0) chunks.push(Buffer.alloc(512 - rem, 0));
    }
    chunks.push(Buffer.alloc(1024, 0));
    return zlib.gzipSync(Buffer.concat(chunks));
  }

  const fakeInstallRoot = path.join(tmpStateDir, "installed-plugin");
  fs.mkdirSync(path.join(fakeInstallRoot, "sidecars/monitor"), { recursive: true });
  fs.writeFileSync(path.join(fakeInstallRoot, "plugin.json"), JSON.stringify({ name: "task-tracker", version: "2.7.0" }), "utf8");
  const fakeTarGz = buildSyntheticTarGz({
    "agy-task-tracker-main/plugin.json": JSON.stringify({ name: "task-tracker", version: "2.9.0" }),
    "agy-task-tracker-main/hooks.json": "{}",
    "agy-task-tracker-main/hooks/progress-hook.mjs": "// v2.9.0",
    "agy-task-tracker-main/sidecars/monitor/sidecar.json": JSON.stringify({ command: "node", args: ["server.mjs"] }),
    "agy-task-tracker-main/sidecars/monitor/server.mjs": "// v2.9.0"
  });
  const parsedTar = extractTarGzFiles(fakeTarGz);
  assert.equal(parsedTar.has("plugin.json"), true);
  assert.equal(parsedTar.has("sidecars/monitor/server.mjs"), true);

  let restartTriggered = false;
  const mockMgr = createPluginUpdateManager({
    pluginRoot: fakeInstallRoot,
    onRestartRequired: () => { restartTriggered = true; },
    fetchImpl: async (url) => {
      if (String(url).includes("plugin.json")) {
        return new Response(JSON.stringify({ name: "task-tracker", version: "2.9.0" }), { status: 200 });
      }
      return new Response(fakeTarGz, { status: 200 });
    }
  });
  const chk = await mockMgr.checkForUpdate({ fresh: true });
  assert.equal(chk.ok, true);
  assert.equal(chk.hasUpdate, true);
  assert.equal(chk.latestVersion, "2.9.0");
  const updRes = await mockMgr.applyUpdate();
  assert.equal(updRes.ok, true);
  assert.equal(updRes.updated, true);
  assert.equal(updRes.version, "2.9.0");
  assert.equal(restartTriggered, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fakeInstallRoot, "plugin.json"), "utf8")).version, "2.9.0");

  // Also test /api/update/status & /api/update/config on the standalone server
  const updStatusRes = await fetch(`http://127.0.0.1:${port}/api/update/status`, { method: "POST", body: "{}" });
  assert.equal(updStatusRes.status, 200);
  const updStatusJson = await updStatusRes.json();
  assert.equal(updStatusJson.ok, true);
  assert.ok(updStatusJson.currentVersion);
  const updCfgRes = await fetch(`http://127.0.0.1:${port}/api/update/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoInstall: true })
  });
  assert.equal(updCfgRes.status, 200);
  const updCfgJson = await updCfgRes.json();
  assert.equal(updCfgJson.autoInstall, true);

  // 6. Verify transient API retry recovery & stale-error clearing
  const retryConvId = "retry-conv-9876-5432";
  const retryTxPath = path.join(tmpStateDir, "retry-transcript.jsonl");
  const r0 = Date.now() - 20 * 60 * 1000;
  fs.writeFileSync(
    retryTxPath,
    [
      JSON.stringify({
        type: "USER_INPUT",
        status: "DONE",
        created_at: new Date(r0).toISOString(),
        content: "<USER_REQUEST>\n执行流水线标注\n</USER_REQUEST>"
      }),
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        status: "ERROR",
        created_at: new Date(r0 + 2000).toISOString(),
        error: "stream reading error: unexpected EOF",
        tool_calls: [{ name: "update_focus", args: { focus: '"【阶段 3/5 · 编写工具】准备标注"' } }]
      }),
      JSON.stringify({
        type: "ERROR_MESSAGE",
        status: "DONE",
        created_at: new Date(r0 + 11 * 60 * 1000).toISOString(),
        content: 'API error (attempt 2): request failed: Post "https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse": EOF'
      })
    ].join("\n"),
    "utf8"
  );
  const retryTxTime = new Date(r0 + 11 * 60 * 1000);
  fs.utimesSync(retryTxPath, retryTxTime, retryTxTime);

  applyHookEvent(
    {
      conversationId: retryConvId,
      invocationNum: 1,
      transcriptPath: retryTxPath,
      lastUserInput: "执行流水线标注"
    },
    "PreInvocation",
    r0 + 1000
  );
  const retryEvPath = path.join(tmpStateDir, "conversations", `${retryConvId}.events.jsonl`);
  fs.utimesSync(retryEvPath, new Date(r0 + 1000), new Date(r0 + 1000));

  // During active transient retry window (even 11m after PreInvocation), phase must NOT freeze as terminal error
  const retryingPayload = getProgressPayload(retryConvId, "", r0 + 11 * 60 * 1000 + 30_000);
  assert.equal(retryingPayload.snapshot.phase, "thinking");
  assert.equal(retryingPayload.snapshot.lastError, "");
  assert.equal(retryingPayload.snapshot.turnEndedAt, 0);
  assert.equal(retryingPayload.snapshot.steps[2].status, "in_progress");

  // If silence exceeds 12m with zero follow-up, transition to error with lastError surfaced
  const stalledPayload = getProgressPayload(retryConvId, "", r0 + 24 * 60 * 1000);
  assert.equal(stalledPayload.snapshot.phase, "error");
  assert.ok(stalledPayload.snapshot.lastError.includes("API error (attempt 2)"));
  assert.equal(stalledPayload.snapshot.steps[2].status, "failed");

  // When execution recovers via tool error -> next tool -> Stop, lastError clears and steps advance
  const rRec = r0 + 12 * 60 * 1000;
  applyHookEvent(
    { conversationId: retryConvId, transcriptPath: retryTxPath, toolCall: { id: "r_t1", name: "run_command", args: { CommandLine: "echo fail" } } },
    "PreToolUse",
    rRec
  );
  applyHookEvent(
    { conversationId: retryConvId, transcriptPath: retryTxPath, toolCall: { id: "r_t1", name: "run_command" }, error: "exit 1" },
    "PostToolUse",
    rRec + 500
  );
  applyHookEvent(
    { conversationId: retryConvId, transcriptPath: retryTxPath, toolCall: { id: "r_uf", name: "update_focus", args: { focus: "【阶段 4/5 · 验证】复核输出" } } },
    "PreToolUse",
    rRec + 1000
  );
  applyHookEvent(
    { conversationId: retryConvId, transcriptPath: retryTxPath, toolCall: { id: "r_uf", name: "update_focus" } },
    "PostToolUse",
    rRec + 1100
  );
  const recoveredPayload = getProgressPayload(retryConvId, "", rRec + 1200);
  assert.equal(recoveredPayload.snapshot.phase, "thinking");
  assert.equal(recoveredPayload.snapshot.lastError, "");
  assert.equal(recoveredPayload.snapshot.steps[3].status, "in_progress");

  // Also ensure GENERIC tail after >45s is NOT misclassified as turn "done"
  const genTxPath = path.join(tmpStateDir, "generic-transcript.jsonl");
  fs.writeFileSync(
    genTxPath,
    JSON.stringify({ type: "GENERIC", status: "DONE", created_at: new Date(r0).toISOString(), content: "ok" }),
    "utf8"
  );
  const genTime = new Date(Date.now() - 90_000);
  fs.utimesSync(genTxPath, genTime, genTime);
  const genParsed = parseTranscriptFile(genTxPath);
  assert.equal(genParsed.inferredPhase, "thinking");
} finally {
  server.close();
  fs.rmSync(tmpStateDir, { recursive: true, force: true });
}

console.log("ALL TESTS PASSED!");
