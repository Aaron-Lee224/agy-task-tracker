#!/usr/bin/env node
/**
 * Task Tracker lifecycle hook handler.
 * Handles: SessionStart, PreInvocation, PreToolUse, PostToolUse, PostInvocation, Stop.
 *
 * Strictly lightweight, zero external deps, fail-open, zero stdout pollution.
 * Writes real-time per-conversation execution state to ~/.agy-task-tracker/conversations/<id>.json
 * so the Sidecar panel updates immediately instead of leaving the user guessing at "working".
 */
import {
  createEmptyState,
  isValidConversationId,
  readConversationState,
  writeConversationState
} from "../lib/state-store.mjs";
import { describeToolCall, normalizeToolName, oneLine, parseArgObject, unquote } from "../lib/tool-labels.mjs";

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

function detectSubagent(payload) {
  if (process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID) return true;
  if (process.env.ANTIGRAVITY_SUBAGENT === "1" || process.env.ANTIGRAVITY_SUBAGENT === "true") return true;
  if (payload.parentConversationId || payload.common?.parentConversationId) return true;
  if (payload.isSubagent || payload.subagent) return true;
  const root = payload.rootConversationId || payload.common?.rootConversationId || process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID;
  const conv = resolveConversationId(payload);
  if (root && conv && root !== conv) return true;
  return false;
}

export function applyHookEvent(payload, explicitEvent = "", nowMs = Date.now()) {
  const eventName = explicitEvent || resolveEventName(payload);
  const convId = resolveConversationId(payload);
  if (!convId) return null;

  const state = readConversationState(convId) || createEmptyState(convId, nowMs);
  state.conversationId = convId;
  state.updatedAt = nowMs;

  if (typeof payload.modelName === "string" && payload.modelName.trim()) {
    state.modelName = payload.modelName.trim();
  }
  if (typeof payload.cwd === "string" && payload.cwd.trim()) {
    state.cwd = payload.cwd.trim();
  }
  if (Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0) {
    state.workspacePaths = payload.workspacePaths.filter((p) => typeof p === "string");
  }
  if (typeof payload.transcriptPath === "string" && payload.transcriptPath.trim()) {
    state.transcriptPath = payload.transcriptPath.trim();
  }
  const parentId =
    payload.parentConversationId ||
    payload.common?.parentConversationId ||
    process.env.ANTIGRAVITY_PARENT_CONVERSATION_ID ||
    "";
  if (parentId) state.parentConversationId = String(parentId);
  if (detectSubagent(payload)) state.isSubagent = true;

  if (typeof payload.lastUserInput === "string" && payload.lastUserInput.trim()) {
    const cleanInput = oneLine(payload.lastUserInput, 160);
    if (cleanInput && cleanInput !== state.lastUserInput) {
      state.lastUserInput = cleanInput;
    }
  }

  if (!state.activeTools || typeof state.activeTools !== "object") {
    state.activeTools = {};
  }
  if (!Array.isArray(state.events)) {
    state.events = [];
  }

  if (eventName === "SessionStart") {
    state.phase = "idle";
    state.phaseStartedAt = nowMs;
    state.activeTools = {};
    state.lastError = "";
  } else if (eventName === "PreInvocation") {
    const invNum = Number(payload.invocationNum);
    const isNewTurn =
      state.phase === "idle" ||
      state.phase === "done" ||
      state.phase === "error" ||
      state.phase === "canceled" ||
      !state.turnStartedAt ||
      (Number.isFinite(invNum) && invNum <= 1 && state.invocationNum > 1);

    if (isNewTurn) {
      state.turnStartedAt = nowMs;
      state.turnEndedAt = 0;
      state.turnCount = (state.turnCount || 0) + 1;
      state.activeTools = {};
      state.events = [];
      state.terminationReason = "";
      state.lastError = "";
      state.liveFocus = "";
      state.liveSteps = [];
      state.focusMilestones = [];
    }
    if (Number.isFinite(invNum)) state.invocationNum = invNum;
    state.phase = "thinking";
    state.phaseStartedAt = nowMs;
  } else if (eventName === "PreToolUse") {
    const tc = payload.toolCall && typeof payload.toolCall === "object" ? payload.toolCall : {};
    const toolName = normalizeToolName(tc.name || "");
    const args = tc.args && typeof tc.args === "object" ? tc.args : {};
    const callId = String(tc.id || `step_${payload.stepIdx ?? nowMs}_${toolName}`);

    if (!state.turnStartedAt) state.turnStartedAt = nowMs;

    // Capture live focus and steps immediately from PreToolUse!
    if (toolName === "update_focus") {
      const f = oneLine(unquote(args.focus || ""), 120);
      if (f) {
        state.liveFocus = f;
        state.liveFocusAt = nowMs;
        if (!Array.isArray(state.focusMilestones)) state.focusMilestones = [];
        if (state.focusMilestones.length === 0 || state.focusMilestones[state.focusMilestones.length - 1].title !== f) {
          state.focusMilestones.push({ title: f, createdAt: nowMs });
          if (state.focusMilestones.length > 16) {
            state.focusMilestones = state.focusMilestones.slice(-16);
          }
        }
      }
    } else if (toolName === "update_steps") {
      const steps = parseArgObject(args.steps);
      if (Array.isArray(steps)) {
        state.liveSteps = steps
          .filter((s) => s && typeof s.title === "string")
          .map((s) => ({
            title: oneLine(s.title, 100),
            status: String(s.status || "pending")
          }));
        state.liveStepsAt = nowMs;
      }
    }

    const desc = describeToolCall(toolName, args);
    const entry = {
      id: callId,
      kind: "tool",
      tool: desc.tool,
      category: desc.category,
      zh: desc.zh,
      en: desc.en,
      detail: desc.detail,
      filePath: desc.filePath,
      command: desc.command,
      stepIdx: Number.isFinite(payload.stepIdx) ? payload.stepIdx : null,
      status: "running",
      startedAt: nowMs,
      endedAt: 0,
      durationMs: 0,
      error: ""
    };

    if (desc.category !== "meta") {
      state.activeTools[callId] = entry;
      const existingIdx = state.events.findIndex((ev) => ev.id === callId);
      if (existingIdx >= 0) {
        state.events[existingIdx] = entry;
      } else {
        state.events.push(entry);
      }
      state.phase = desc.category === "wait" ? "waiting_user" : "running_tool";
      state.phaseStartedAt = nowMs;
    }
  } else if (eventName === "PostToolUse") {
    const tc = payload.toolCall && typeof payload.toolCall === "object" ? payload.toolCall : {};
    const toolName = normalizeToolName(tc.name || "");
    const callId = String(tc.id || "");
    const errText = typeof payload.error === "string" && payload.error.trim() ? oneLine(payload.error, 200) : "";

    let matched = callId ? state.activeTools[callId] : null;
    if (matched) {
      delete state.activeTools[callId];
    } else if (toolName) {
      // Fallback match by tool name if id differed
      for (const [k, v] of Object.entries(state.activeTools)) {
        if (v.tool === toolName) {
          matched = v;
          delete state.activeTools[k];
          break;
        }
      }
    }

    const idx = callId
      ? state.events.findIndex((ev) => ev.id === callId)
      : state.events.findLastIndex((ev) => ev.tool === toolName && ev.status === "running");

    if (idx >= 0) {
      const ev = state.events[idx];
      ev.status = errText ? "error" : "done";
      ev.endedAt = nowMs;
      ev.durationMs = Math.max(0, nowMs - (ev.startedAt || nowMs));
      if (errText) ev.error = errText;
    } else if (toolName && toolName !== "update_focus" && toolName !== "update_steps") {
      const desc = describeToolCall(toolName, tc.args || {});
      state.events.push({
        id: callId || `post_${nowMs}_${toolName}`,
        kind: "tool",
        tool: desc.tool,
        category: desc.category,
        zh: desc.zh,
        en: desc.en,
        detail: desc.detail,
        filePath: desc.filePath,
        command: desc.command,
        stepIdx: Number.isFinite(payload.stepIdx) ? payload.stepIdx : null,
        status: errText ? "error" : "done",
        startedAt: matched?.startedAt || nowMs,
        endedAt: nowMs,
        durationMs: matched?.startedAt ? Math.max(0, nowMs - matched.startedAt) : 0,
        error: errText
      });
    }

    if (errText) state.lastError = errText;

    const remaining = Object.keys(state.activeTools).length;
    if (remaining === 0) {
      state.phase = "thinking";
      state.phaseStartedAt = nowMs;
    }
  } else if (eventName === "PostInvocation") {
    const remaining = Object.keys(state.activeTools).length;
    if (remaining === 0 && state.phase !== "done" && state.phase !== "error") {
      state.phase = "finalizing";
      state.phaseStartedAt = nowMs;
    }
  } else if (eventName === "Stop") {
    const reason = String(payload.terminationReason || "NO_TOOL_CALL");
    const errText = typeof payload.error === "string" && payload.error.trim() ? oneLine(payload.error, 200) : "";
    state.terminationReason = reason;
    state.turnEndedAt = nowMs;

    // Close any lingering running tools
    for (const ev of state.events) {
      if (ev.status === "running") {
        ev.status = reason === "ERROR" || errText ? "error" : "done";
        ev.endedAt = nowMs;
        ev.durationMs = Math.max(0, nowMs - (ev.startedAt || nowMs));
      }
    }
    state.activeTools = {};

    if (reason === "ERROR" || errText) {
      state.phase = "error";
      state.lastError = errText || reason;
    } else if (reason === "USER_CANCELED") {
      state.phase = "canceled";
    } else {
      state.phase = "done";
    }
    state.phaseStartedAt = nowMs;
  }

  writeConversationState(convId, state);
  return state;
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
  try {
    applyHookEvent(payload, eventName);
  } catch {
    // Always fail-open so we never break the agent loop
  }
  process.stdout.write(defaultOutputForEvent(eventName));
}

// Run when executed directly as a CLI hook
const invokedDirectly =
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").toLowerCase().endsWith("progress-hook.mjs");

if (invokedDirectly) {
  main().catch(() => {
    process.stdout.write(defaultOutputForEvent(process.argv[2] || ""));
  });
}
