import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_TIMELINE_EVENTS = 160;
const SAFE_CONV_RE = /^[A-Za-z0-9._-]{4,128}$/;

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

export function readConversationState(convId) {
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
      // Fallback on Windows when destination is briefly locked by reader
      fs.writeFileSync(filePath, JSON.stringify(state), "utf8");
      try {
        fs.unlinkSync(tmpPath);
      } catch {}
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
  const items = [];
  for (const name of entries) {
    if (!name.endsWith(".json")) continue;
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      items.push({ full, mtimeMs: stat.mtimeMs, convId: name.slice(0, -5) });
    } catch {}
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const out = [];
  for (const item of items.slice(0, maxCount)) {
    try {
      const data = JSON.parse(fs.readFileSync(item.full, "utf8"));
      if (data && typeof data === "object") {
        out.push({ ...data, conversationId: data.conversationId || item.convId, _mtimeMs: item.mtimeMs });
      }
    } catch {}
  }
  return out;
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
    activeTools: {}, // callId -> { id, tool, category, zh, en, detail, filePath, command, stepIdx, startedAt }
    events: [], // [{ id, kind, tool, category, zh, en, detail, status, startedAt, endedAt, durationMs, error, stepIdx }]
    updatedAt: nowMs
  };
}
