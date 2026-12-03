import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describeToolCall, normalizeToolName, oneLine, parseArgObject, unquote } from "./tool-labels.mjs";

const MAX_TIMELINE_EVENTS = 160;
const MAX_LOG_BYTES_BEFORE_COMPACT = 256 * 1024;
const SAFE_CONV_RE = /^[A-Za-z0-9._-]{4,128}$/;

const replayCache = new Map(); // filePath -> { key, state }

export function getStateRoot() {
  const custom = process.env.AGY_TASK_TRACKER_STATE_DIR;
  if (typeof custom === "string" && custom.trim()) {
    return path.resolve(custom.trim());
  }
  return path.join(os.homedir(), ".agy-task-tracker");
}

export function getConversationsDir() {
  return path.join(getStateRoot(), "conversations");
}

export function isValidConversationId(id) {
  return typeof id === "string" && SAFE_CONV_RE.test(id.trim());
}

export function getConversationStatePath(convId) {
  if (!isValidConversationId(convId)) return "";
  return path.join(getConversationsDir(), `${convId.trim()}.json`);
}

export function getConversationEventLogPath(convId) {
  if (!isValidConversationId(convId)) return "";
  return path.join(getConversationsDir(), `${convId.trim()}.events.jsonl`);
}

export function createEmptyState(convId, nowMs = Date.now()) {
  return {
    conversationId: convId,
    phase: "idle", // idle | thinking | running_tool | finalizing | waiting_user | done | error | canceled
    phaseStartedAt: nowMs,
    turnStartedAt: 0,
    turnEndedAt: 0,
    turnCount: 0,
    invocationNum: 0,
    lastUserInput: "",
    modelName: "",
    cwd: "",
    workspacePaths: [],
    transcriptPath: "",
    parentConversationId: "",
    isSubagent: false,
    terminationReason: "",
    lastError: "",
    liveFocus: "",
    liveFocusAt: 0,
    liveSteps: [],
    liveStepsAt: 0,
    focusMilestones: [],
    hasEverUsedFocus: false,
    prevTurnHadTools: false,
    prevTurnHadFocus: false,
    currentTurnRemindedInv0: false,
    currentTurnRemindedInv1: false,
    activeTools: {},
    events: [],
    updatedAt: nowMs
  };
}

/**
 * Pure reducer that applies one captured hook record to a conversation state object.
 * Used when replaying the append-only `.events.jsonl` log so parallel hooks never clobber each other.
 */
export function reduceHookRecord(state, record) {
  if (!record || typeof record !== "object") return state;
  const nowMs = Number(record.ts) || Date.now();
  const eventName = String(record.event || "");
  const payload = record.payload && typeof record.payload === "object" ? record.payload : {};

  state.updatedAt = Math.max(state.updatedAt || 0, nowMs);

  if (payload.modelName) state.modelName = payload.modelName;
  if (payload.cwd) state.cwd = payload.cwd;
  if (Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0) {
    state.workspacePaths = payload.workspacePaths;
  }
  if (payload.transcriptPath) state.transcriptPath = payload.transcriptPath;
  if (payload.parentConversationId) state.parentConversationId = payload.parentConversationId;
  if (payload.isSubagent) state.isSubagent = true;

  const cleanInput = payload.lastUserInput ? oneLine(payload.lastUserInput, 160) : "";
  const inputChanged = Boolean(cleanInput && state.lastUserInput && cleanInput !== state.lastUserInput);
  if (cleanInput) {
    state.lastUserInput = cleanInput;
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
      inputChanged ||
      (Number.isFinite(invNum) && invNum <= 1 && state.invocationNum > 1);

    if (isNewTurn) {
      // Snapshot whether the previous turn ran tools without updating focus so PreInvocation can remind forgotten chats
      if (state.turnStartedAt > 0) {
        state.prevTurnHadTools = Array.isArray(state.events) && state.events.length > 0;
        state.prevTurnHadFocus = Boolean(state.liveFocus) || (Array.isArray(state.focusMilestones) && state.focusMilestones.length > 0);
      }
      state.turnStartedAt = nowMs;
      state.turnEndedAt = 0;
      state.turnCount = (state.turnCount || 0) + 1;
      state.activeTools = {};
      state.events = [];
      state.terminationReason = "";
      state.lastError = "";
      state.liveFocus = "";
      state.liveFocusAt = 0;
      state.liveSteps = [];
      state.liveStepsAt = 0;
      state.focusMilestones = [];
      state.currentTurnRemindedInv0 = false;
      state.currentTurnRemindedInv1 = false;
    }
    if (record.remindedInv === 0) state.currentTurnRemindedInv0 = true;
    if (record.remindedInv === 1) state.currentTurnRemindedInv1 = true;
    if (Number.isFinite(invNum)) state.invocationNum = invNum;
    state.lastError = "";
    state.terminationReason = "";
    state.phase = "thinking";
    state.phaseStartedAt = nowMs;
  } else if (eventName === "PreToolUse") {
    const tc = payload.toolCall && typeof payload.toolCall === "object" ? payload.toolCall : {};
    const toolName = normalizeToolName(tc.name || "");
    const args = tc.args && typeof tc.args === "object" ? tc.args : {};
    const callId = String(tc.id || `step_${payload.stepIdx ?? nowMs}_${toolName}`);

    if (!state.turnStartedAt) state.turnStartedAt = nowMs;
    state.lastError = "";
    state.terminationReason = "";

    if (toolName === "update_focus") {
      const f = oneLine(unquote(args.focus || ""), 120);
      if (f) {
        state.hasEverUsedFocus = true;
        state.liveFocus = f;
        state.liveFocusAt = nowMs;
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
      change: desc.change || null,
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

    if (errText) {
      state.lastError = errText;
    } else {
      state.lastError = "";
    }

    if (Object.keys(state.activeTools).length === 0) {
      state.phase = "thinking";
      state.phaseStartedAt = nowMs;
    }
  } else if (eventName === "PostInvocation") {
    if (Object.keys(state.activeTools).length === 0 && state.phase !== "done" && state.phase !== "error") {
      state.phase = "finalizing";
      state.phaseStartedAt = nowMs;
    }
  } else if (eventName === "Stop") {
    const reason = String(payload.terminationReason || "NO_TOOL_CALL");
    const errText = typeof payload.error === "string" && payload.error.trim() ? oneLine(payload.error, 200) : "";
    state.terminationReason = reason;
    state.turnEndedAt = nowMs;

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
      state.lastError = "";
    } else {
      state.phase = "done";
      state.lastError = "";
    }
    state.phaseStartedAt = nowMs;
  }

  if (state.events.length > MAX_TIMELINE_EVENTS) {
    state.events = state.events.slice(-MAX_TIMELINE_EVENTS);
  }
  return state;
}

/**
 * Append one hook event atomically to `<convId>.events.jsonl`.
 * Avoids read-modify-write race conditions when Antigravity executes parallel tool calls.
 */
export function appendHookEvent(convId, record) {
  const logPath = getConversationEventLogPath(convId);
  if (!logPath) return false;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    // Compact oversized log on clean SessionStart boundaries
    if (record.event === "SessionStart") {
      try {
        const st = fs.statSync(logPath);
        if (st.size > MAX_LOG_BYTES_BEFORE_COMPACT) {
          fs.writeFileSync(logPath, JSON.stringify(record) + "\n", "utf8");
          replayCache.delete(logPath);
          return true;
        }
      } catch {}
    }
    fs.appendFileSync(logPath, JSON.stringify(record) + "\n", "utf8");
    return true;
  } catch {
    return false;
  }
}

function replayEventLog(convId, logPath) {
  let stat;
  try {
    stat = fs.statSync(logPath);
  } catch {
    replayCache.delete(logPath);
    return null;
  }
  const key = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
  const hit = replayCache.get(logPath);
  if (hit && hit.key === key) {
    return hit.state;
  }

  let raw;
  try {
    raw = fs.readFileSync(logPath, "utf8");
  } catch {
    return null;
  }

  const state = createEmptyState(convId, stat.mtimeMs);
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      reduceHookRecord(state, rec);
    } catch {
      // Skip any partially written trailing line
    }
  }

  replayCache.set(logPath, { key, state });
  if (replayCache.size > 64) {
    replayCache.delete(replayCache.keys().next().value);
  }
  return state;
}

export function readConversationState(convId) {
  const logPath = getConversationEventLogPath(convId);
  const replayed = logPath ? replayEventLog(convId.trim(), logPath) : null;
  if (replayed) return replayed;

  // Fallback to legacy monolithic `.json` if present
  const filePath = getConversationStatePath(convId);
  if (!filePath) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeConversationState(convId, state) {
  const filePath = getConversationStatePath(convId);
  if (!filePath) return false;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (Array.isArray(state.events) && state.events.length > MAX_TIMELINE_EVENTS) {
      state.events = state.events.slice(-MAX_TIMELINE_EVENTS);
    }
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), "utf8");
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(state), "utf8");
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    return true;
  } catch {
    return false;
  }
}

export function listTrackedConversationStates(maxCount = 40) {
  const dir = getConversationsDir();
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const byConv = new Map();
  for (const name of entries) {
    let convId = "";
    let isLog = false;
    if (name.endsWith(".events.jsonl")) {
      convId = name.slice(0, -13);
      isLog = true;
    } else if (name.endsWith(".json")) {
      convId = name.slice(0, -5);
    } else {
      continue;
    }
    if (!isValidConversationId(convId)) continue;
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      const prev = byConv.get(convId);
      if (!prev || (isLog && !prev.isLog) || (isLog === prev.isLog && stat.mtimeMs > prev.mtimeMs)) {
        byConv.set(convId, { convId, mtimeMs: stat.mtimeMs, isLog });
      }
    } catch {}
  }

  const sorted = [...byConv.values()].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, maxCount);
  const out = [];
  for (const item of sorted) {
    const data = readConversationState(item.convId);
    if (data) {
      out.push({ ...data, conversationId: data.conversationId || item.convId, _mtimeMs: item.mtimeMs });
    }
  }
  return out;
}
