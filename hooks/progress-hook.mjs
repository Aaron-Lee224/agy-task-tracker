#!/usr/bin/env node
/**
 * Task Tracker lifecycle hook handler (v2.4.0).
 * Handles: SessionStart, PreInvocation, PreToolUse, PostToolUse, PostInvocation, Stop.
 *
 * Uses atomic append-only `.events.jsonl` writes (`fs.appendFileSync`) so concurrent
 * parallel tool calls NEVER clobber each other's state. Strictly fail-open (<5ms).
 */
import {
  appendHookEvent,
  isValidConversationId,
  readConversationState
} from "../lib/state-store.mjs";
import { oneLine } from "../lib/tool-labels.mjs";

function readStdin(timeoutMs = 1500) {
  return new Promise((resolve) => {
    let data = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(data);
    };
    const timer = setTimeout(finish, timeoutMs);
    if (process.stdin.isTTY) {
      finish();
      return;
    }
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    try {
      process.stdin.resume();
    } catch {
      finish();
    }
  });
}

function resolveConversationId(payload) {
  const candidates = [
    payload.conversationId,
    payload.conversation_id,
    payload.common?.conversationId,
    payload.common?.conversation_id,
    process.env.ANTIGRAVITY_CONVERSATION_ID
  ];
  for (const c of candidates) {
    if (isValidConversationId(c)) return c.trim();
  }
  return "";
}

function resolveEventName(payload) {
  return String(
    payload.hookEventName ||
      payload.hook_event_name ||
      process.argv[2] ||
      ""
  ).trim();
}

function defaultOutputForEvent(eventName) {
  if (eventName === "PreToolUse" || eventName === "Stop") {
    return '{"decision":"allow"}\n';
  }
  return "{}\n";
}

function detectSubagent(payload, convId) {
  if (process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID) return true;
  if (process.env.ANTIGRAVITY_SUBAGENT === "1" || process.env.ANTIGRAVITY_SUBAGENT === "true") return true;
  if (payload.parentConversationId || payload.common?.parentConversationId) return true;
  if (payload.isSubagent || payload.subagent) return true;
  const root = payload.rootConversationId || payload.common?.rootConversationId || process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID;
  if (root && convId && root !== convId) return true;
  return false;
}

function sanitizeToolCall(rawTc) {
  if (!rawTc || typeof rawTc !== "object") return undefined;
  const args = rawTc.args && typeof rawTc.args === "object" ? rawTc.args : {};
  const compactArgs = {};
  for (const key of [
    "focus",
    "steps",
    "Path",
    "AbsolutePath",
    "TargetFile",
    "path",
    "file_path",
    "DirectoryPath",
    "StartLine",
    "EndLine",
    "CommandLine",
    "command",
    "toolSummary",
    "toolAction",
    "Query",
    "query",
    "Pattern",
    "Role",
    "TypeName",
    "Action",
    "Description",
    "Target",
    "Replacement",
    "TargetContent",
    "ReplacementContent",
    "Content",
    "CodeContent",
    "ReplacementChunks"
  ]) {
    if (args[key] !== undefined) {
      const val = args[key];
      const maxLen =
        key === "Target" ||
        key === "Replacement" ||
        key === "TargetContent" ||
        key === "ReplacementContent" ||
        key === "Content" ||
        key === "CodeContent" ||
        key === "CommandLine"
          ? 2400
          : 320;
      compactArgs[key] = typeof val === "string" ? val.slice(0, maxLen) : val;
    }
  }
  return {
    id: typeof rawTc.id === "string" ? rawTc.id : "",
    name: typeof rawTc.name === "string" ? rawTc.name : "",
    args: compactArgs
  };
}

const FOCUS_REMINDER_TEXT =
  "[task-tracker 强制流程展示] 只要本轮回复需要调用任意工具（含查代码/读文件/跑命令），严禁静默调用：1) 每次调用工具并行调用 update_focus(\"【阶段 k/N · 动作】具体内容\")；2) 禁止调用 update_steps；3) 必须随工具在回复正文输出彩色进度块（第1批工具前用 > [!NOTE] 🧠 阶段 1/N · 思考与规划，推进用 > [!IMPORTANT] ⚡，完成用 > [!TIP] ✅）。仅 0 工具调用的纯闲聊可跳过。";

const FOCUS_URGENT_REMINDER_TEXT =
  "[task-tracker 纠偏] 检测到上一批工具调用遗漏了 update_focus 与彩色进度块。从本步起必须并行调用 update_focus 并输出 > [!IMPORTANT] ⚡ 推进块，最终回复顶部输出 > [!TIP] ✅ 完成块。";

export function applyHookEvent(payload, explicitEvent = "", nowMs = Date.now()) {
  const eventName = explicitEvent || resolveEventName(payload);
  const convId = resolveConversationId(payload);
  if (!convId || !eventName) return { state: null, hookOutput: defaultOutputForEvent(eventName) };

  const parentId = String(
    payload.parentConversationId ||
      payload.common?.parentConversationId ||
      process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID ||
      ""
  ).trim();
  const isSubagent = detectSubagent(payload, convId);

  const compactPayload = {
    ...(typeof payload.modelName === "string" && payload.modelName.trim() ? { modelName: payload.modelName.trim() } : {}),
    ...(typeof payload.cwd === "string" && payload.cwd.trim() ? { cwd: payload.cwd.trim() } : {}),
    ...(Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0
      ? { workspacePaths: payload.workspacePaths.filter((p) => typeof p === "string").slice(0, 8) }
      : {}),
    ...(typeof payload.transcriptPath === "string" && payload.transcriptPath.trim()
      ? { transcriptPath: payload.transcriptPath.trim() }
      : {}),
    ...(parentId ? { parentConversationId: parentId } : {}),
    ...(isSubagent ? { isSubagent: true } : {}),
    ...(typeof payload.lastUserInput === "string" && payload.lastUserInput.trim()
      ? { lastUserInput: oneLine(payload.lastUserInput, 160) }
      : {}),
    ...(Number.isFinite(Number(payload.invocationNum)) ? { invocationNum: Number(payload.invocationNum) } : {}),
    ...(Number.isFinite(Number(payload.stepIdx)) ? { stepIdx: Number(payload.stepIdx) } : {}),
    ...(payload.toolCall ? { toolCall: sanitizeToolCall(payload.toolCall) } : {}),
    ...(typeof payload.error === "string" && payload.error.trim() ? { error: oneLine(payload.error, 200) } : {}),
    ...(typeof payload.terminationReason === "string" && payload.terminationReason.trim()
      ? { terminationReason: payload.terminationReason.trim() }
      : {})
  };

  let hookOutput = defaultOutputForEvent(eventName);
  let remindedInv;

  if (eventName === "PreInvocation" && !isSubagent) {
    const prevState = readConversationState(convId);
    const invNum = Number(payload.invocationNum);
    const initialSteps = Number(payload.initialNumSteps);
    const isFreshTurnEntry = Number.isFinite(invNum) ? invNum === 0 : !prevState || prevState.phase !== "thinking";
    const isLongChat = Number.isFinite(initialSteps) && initialSteps >= 12;
    const prevSkipped = Boolean(prevState?.prevTurnHadTools && !prevState?.prevTurnHadFocus);
    const currentTurnAlreadyFocused = Boolean(prevState?.liveFocus) || (prevState?.focusMilestones?.length || 0) > 0;
    const currentTurnUsedTools = (prevState?.events?.length || 0) > 0;

    if (isFreshTurnEntry && (!prevState || prevSkipped || isLongChat || !prevState.hasEverUsedFocus) && !prevState?.currentTurnRemindedInv0) {
      remindedInv = 0;
      hookOutput =
        JSON.stringify({
          injectSteps: [
            {
              systemMessage: {
                systemMessage: FOCUS_REMINDER_TEXT
              }
            }
          ]
        }) + "\n";
    } else if (
      Number.isFinite(invNum) &&
      invNum === 1 &&
      currentTurnUsedTools &&
      !currentTurnAlreadyFocused &&
      !prevState?.currentTurnRemindedInv1
    ) {
      remindedInv = 1;
      hookOutput =
        JSON.stringify({
          injectSteps: [
            {
              systemMessage: {
                systemMessage: FOCUS_URGENT_REMINDER_TEXT
              }
            }
          ]
        }) + "\n";
    }
  }

  appendHookEvent(convId, {
    ts: nowMs,
    event: eventName,
    ...(remindedInv !== undefined ? { remindedInv } : {}),
    payload: compactPayload
  });
  return { state: readConversationState(convId), hookOutput };
}

async function main() {
  const cliEvent = process.argv[2] || "";
  const raw = (await readStdin(1500)).trim();
  let payload = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed;
      }
    } catch {}
  }
  const eventName = resolveEventName(payload) || cliEvent;
  let output = defaultOutputForEvent(eventName);
  try {
    const res = applyHookEvent(payload, eventName);
    if (res?.hookOutput) output = res.hookOutput;
  } catch {
    // Always fail-open so we never break the agent loop
  }
  process.stdout.write(output);
}

const invokedDirectly =
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").toLowerCase().endsWith("progress-hook.mjs");

if (invokedDirectly) {
  main().catch(() => {
    process.stdout.write(defaultOutputForEvent(process.argv[2] || ""));
  });
}
