import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  describeToolCall,
  extractThinkingSummary,
  normalizeToolName,
  oneLine,
  parseArgObject,
  shortFileName,
  unquote
} from "./tool-labels.mjs";

const transcriptCache = new Map(); // filePath -> { key, parsed }
const MAX_CACHE_ENTRIES = 64;
const MAX_TRANSCRIPT_READ_BYTES = 8 * 1024 * 1024; // 8 MiB safety cap (tail-read if larger)

export function findAppDataDirs() {
  const dirs = [];
  const seen = new Set();
  const addIfBrain = (candidate) => {
    if (!candidate) return;
    const norm = path.resolve(candidate);
    if (seen.has(norm)) return;
    if (fs.existsSync(path.join(norm, "brain"))) {
      seen.add(norm);
      dirs.push(norm);
    }
  };

  // Derive from ANTIGRAVITY_EXECUTABLE_DATA_DIR when running as a managed sidecar
  const execData = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
  if (execData) {
    let cur = path.resolve(execData);
    for (let i = 0; i < 8; i++) {
      if (path.basename(cur) === "sidecar_data") {
        addIfBrain(path.dirname(cur));
        break;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }

  // Standard ~/.gemini/<product> locations (antigravity, antigravity-ide, antigravity-cli)
  const geminiRoot = path.join(os.homedir(), ".gemini");
  try {
    for (const name of fs.readdirSync(geminiRoot)) {
      addIfBrain(path.join(geminiRoot, name));
    }
  } catch {}

  return dirs;
}

export function locateTranscriptPath(convId, hintPath = "") {
  if (hintPath && typeof hintPath === "string") {
    try {
      // Prefer compact sibling transcript.jsonl over huge transcript_full.jsonl
      if (/transcript_full\.jsonl$/i.test(hintPath)) {
        const compact = hintPath.replace(/transcript_full\.jsonl$/i, "transcript.jsonl");
        if (fs.existsSync(compact)) return compact;
      }
      if (fs.existsSync(hintPath)) return hintPath;
    } catch {}
  }
  if (!convId) return "";
  for (const appData of findAppDataDirs()) {
    const candidate = path.join(appData, "brain", convId, ".system_generated", "logs", "transcript.jsonl");
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {}
  }
  return "";
}

export function listRecentBrainConversations(limit = 25) {
  const found = new Map();
  for (const appData of findAppDataDirs()) {
    const brainDir = path.join(appData, "brain");
    let ids;
    try {
      ids = fs.readdirSync(brainDir);
    } catch {
      continue;
    }
    for (const id of ids) {
      if (!/^[A-Za-z0-9._-]{8,128}$/.test(id)) continue;
      const txPath = path.join(brainDir, id, ".system_generated", "logs", "transcript.jsonl");
      try {
        const stat = fs.statSync(txPath);
        const prev = found.get(id);
        if (!prev || stat.mtimeMs > prev.mtimeMs) {
          found.set(id, {
            conversationId: id,
            transcriptPath: txPath,
            mtimeMs: stat.mtimeMs,
            size: stat.size
          });
        }
      } catch {}
    }
  }
  return [...found.values()].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limit);
}

function readBoundedFileText(filePath, size) {
  if (size <= MAX_TRANSCRIPT_READ_BYTES) {
    return fs.readFileSync(filePath, "utf8");
  }
  // Tail-read the last MAX_TRANSCRIPT_READ_BYTES bytes on huge transcripts
  const fd = fs.openSync(filePath, "r");
  try {
    const offset = Math.max(0, size - MAX_TRANSCRIPT_READ_BYTES);
    const buf = Buffer.allocUnsafe(size - offset);
    let total = 0;
    while (total < buf.length) {
      const n = fs.readSync(fd, buf, total, buf.length - total, offset + total);
      if (n <= 0) break;
      total += n;
    }
    const text = buf.subarray(0, total).toString("utf8");
    const firstNl = text.indexOf("\n");
    return firstNl >= 0 ? text.slice(firstNl + 1) : text;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {}
  }
}

function extractUserPromptText(rawContent) {
  const text = String(rawContent || "");
  const match = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const clean = match ? match[1] : text;
  return oneLine(clean, 140);
}

function extractToolOutputPreview(toolName, respStep) {
  if (!respStep || typeof respStep.content !== "string") return "";
  const raw = respStep.content
    .replace(/^(?:Created At|Completed At):[^\n]*\n?/gim, "")
    .trim();
  if (!raw) return "";
  const lower = toolName.toLowerCase();
  if (lower === "run_command" || lower === "edit_file" || lower === "write_file") {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "");
    return lines.slice(0, 12).join("\n").slice(0, 900);
  }
  return "";
}

/**
 * Detect whether a transcript error message is an automatic transient retry
 * (e.g. `API error (attempt 1/2): ... EOF`) rather than a fatal terminal error.
 */
export function isRetryableApiError(text, stepType = "", stepStatus = "") {
  const s = oneLine(text || "", 240);
  if (!s) return false;
  if (/API error\s*\(\s*attempt\s*\d+\s*\)/i.test(s)) return true;
  if (
    stepType === "PLANNER_RESPONSE" &&
    stepStatus === "ERROR" &&
    /(unexpected EOF|stream reading error|stream idle timeout|context deadline exceeded|ECONNRESET|ETIMEDOUT)/i.test(s)
  ) {
    return true;
  }
  return false;
}

/**
 * Dynamically infer phase and error from the parsed last step using current `ageMs`
 * so cached transcript entries transition cleanly if a transient retry later stalls.
 */
export function inferPhaseFromLastStep(lastStepInfo, ageMs = 0) {
  if (!lastStepInfo) {
    return { inferredPhase: "idle", lastError: "", isRetrying: false };
  }
  const safeAgeMs = Math.max(0, Number(ageMs) || 0);
  const lastType = String(lastStepInfo.type || "");
  const lastStatus = String(lastStepInfo.status || "");
  const rawErr = oneLine(lastStepInfo.errorText || "", 200);

  if (lastType === "ERROR_MESSAGE" && lastStepInfo.retryable) {
    // Antigravity writes `API error (attempt N)` while automatically retrying (up to 10m stream timeout)
    if (safeAgeMs < 12 * 60 * 1000) {
      return { inferredPhase: "thinking", lastError: "", isRetrying: true };
    }
    return { inferredPhase: "error", lastError: rawErr, isRetrying: false };
  }
  if (lastType === "PLANNER_RESPONSE" && lastStatus === "ERROR" && lastStepInfo.retryable) {
    if (safeAgeMs < 2 * 60 * 1000) {
      return { inferredPhase: "thinking", lastError: "", isRetrying: true };
    }
    return { inferredPhase: "error", lastError: rawErr, isRetrying: false };
  }
  if (lastStatus === "ERROR" || lastType === "ERROR_MESSAGE") {
    return { inferredPhase: "error", lastError: rawErr, isRetrying: false };
  }
  if (lastType === "USER_INPUT") {
    return { inferredPhase: safeAgeMs < 120_000 ? "thinking" : "idle", lastError: "", isRetrying: false };
  }
  if (lastType === "PLANNER_RESPONSE") {
    if (lastStepInfo.hasToolCalls) {
      return { inferredPhase: safeAgeMs < 300_000 ? "running_tool" : "idle", lastError: "", isRetrying: false };
    }
    return { inferredPhase: "done", lastError: "", isRetrying: false };
  }
  if (lastType === "GENERIC") {
    // Completed tool result precedes the next planner response; never falsely mark the turn done
    return { inferredPhase: safeAgeMs < 600_000 ? "thinking" : "idle", lastError: "", isRetrying: false };
  }
  return { inferredPhase: safeAgeMs < 45_000 ? "thinking" : "done", lastError: "", isRetrying: false };
}

function parseIsoMs(ts) {
  if (!ts) return 0;
  const n = Date.parse(String(ts));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Parse a conversation's transcript.jsonl with mtime+size caching.
 * Returns structured turn info, checklist steps, focus, timeline, metrics, and subagent refs.
 */
export function parseTranscriptFile(filePath) {
  if (!filePath) return null;
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    transcriptCache.delete(filePath);
    return null;
  }
  const cacheKey = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
  const cached = transcriptCache.get(filePath);
  if (cached && cached.key === cacheKey) {
    return cached.parsed;
  }

  let text;
  try {
    text = readBoundedFileText(filePath, stat.size);
  } catch {
    return null;
  }

  const lines = text.split(/\r?\n/);
  const entries = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === "object") entries.push(obj);
    } catch {
      // Ignore partially flushed trailing line
    }
  }

  let model = "";
  let firstUserPrompt = "";
  let lastUserPrompt = "";
  let currentTurnStartIdx = 0;
  let currentTurnStartedAt = 0;
  let turnCount = 0;
  let latestFocus = "";
  let latestFocusAt = 0;
  let latestSteps = [];
  let latestStepsAt = 0;
  let latestThinking = "";
  let latestThinkingAt = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheReadTokens = 0;
  let lastInputTokens = 0;
  let lastOutputTokens = 0;
  let lastCacheReadTokens = 0;

  const subagentIds = new Set();
  const filesRead = new Set();
  const filesEdited = new Set();
  let commandCount = 0;

  // Locate current turn boundary
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.type === "USER_INPUT") {
      turnCount += 1;
      currentTurnStartIdx = i;
      currentTurnStartedAt = parseIsoMs(e.created_at);
      const prompt = extractUserPromptText(e.content);
      if (prompt) {
        if (!firstUserPrompt) firstUserPrompt = prompt;
        lastUserPrompt = prompt;
      }
    }
  }

  const timeline = [];
  const allTurnTimeline = [];
  const thinkingEntries = [];
  const focusMilestones = [];
  let lastStep = null;
  let prevTurnStepTs = currentTurnStartedAt || 0;
  let turnInputTokens = 0;
  let turnOutputTokens = 0;
  let turnCacheReadTokens = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const inCurrentTurn = i >= currentTurnStartIdx;
    const createdAt = parseIsoMs(e.created_at);
    lastStep = e;

    if (e.model) model = String(e.model);

    if (e.type === "PLANNER_RESPONSE") {
      const stepIn = Number.isFinite(e.input_tokens) ? e.input_tokens : 0;
      const stepOut = Number.isFinite(e.output_tokens) ? e.output_tokens : 0;
      const stepCache = Number.isFinite(e.cache_read_tokens) ? e.cache_read_tokens : 0;

      if (stepIn > 0) {
        totalInputTokens += stepIn;
        lastInputTokens = stepIn;
      }
      if (stepOut > 0) {
        totalOutputTokens += stepOut;
        lastOutputTokens = stepOut;
      }
      if (stepCache > 0) {
        totalCacheReadTokens += stepCache;
        lastCacheReadTokens = stepCache;
      }
      if (inCurrentTurn) {
        turnInputTokens += stepIn;
        turnOutputTokens += stepOut;
        turnCacheReadTokens += stepCache;
      }

      const calls = Array.isArray(e.tool_calls) ? e.tool_calls : [];
      const thoughtActions = [];
      let lastRespAt = createdAt;

      // Also capture explicit `阶段 k/N` Alert titles emitted in visible planner content
      if (inCurrentTurn && typeof e.content === "string" && e.content.includes("阶段")) {
        const stageMatches = [...e.content.matchAll(/阶段\s*(\d+\/\d+)\s*[·・\-:]?\s*([^`\n*]{2,40})/g)];
        for (const sm of stageMatches) {
          const title = oneLine(`【阶段 ${sm[1]}】${sm[2].replace(/[*`]/g, "").trim()}`, 100);
          if (title && (focusMilestones.length === 0 || focusMilestones[focusMilestones.length - 1].title !== title)) {
            focusMilestones.push({ title, createdAt });
          }
        }
      }

      for (let cIdx = 0; cIdx < calls.length; cIdx++) {
        const tc = calls[cIdx];
        if (!tc || !tc.name) continue;
        const toolName = normalizeToolName(tc.name);
        const args = tc.args && typeof tc.args === "object" ? tc.args : {};

        if (toolName === "update_focus") {
          const f = oneLine(unquote(args.focus || ""), 120);
          if (f && inCurrentTurn) {
            latestFocus = f;
            latestFocusAt = createdAt;
            if (focusMilestones.length === 0 || focusMilestones[focusMilestones.length - 1].title !== f) {
              focusMilestones.push({ title: f, createdAt });
            }
          }
          continue;
        }

        if (toolName === "update_steps") {
          if (inCurrentTurn) {
            const parsedSteps = parseArgObject(args.steps);
            if (Array.isArray(parsedSteps)) {
              latestSteps = parsedSteps
                .filter((s) => s && typeof s.title === "string")
                .map((s) => ({
                  title: oneLine(s.title, 100),
                  status: String(s.status || "pending")
                }));
              latestStepsAt = createdAt;
            }
          }
          continue;
        }

        const desc = describeToolCall(toolName, args);
        if (inCurrentTurn) {
          thoughtActions.push({ zh: desc.zh, en: desc.en, category: desc.category });
          if (desc.category === "read" && desc.filePath) filesRead.add(shortFileName(desc.filePath));
          if (desc.category === "edit" && desc.filePath) filesEdited.add(shortFileName(desc.filePath));
          if (desc.category === "command") commandCount += 1;
        }

        // Look ahead to the corresponding tool response step if present
        const nextIdx = i + 1 + cIdx;
        const respStep = entries[nextIdx];
        const hasResp = Boolean(respStep && respStep.type !== "PLANNER_RESPONSE" && respStep.type !== "USER_INPUT");
        const respStatus = hasResp ? String(respStep.status || "DONE") : "RUNNING";
        const respAt = hasResp ? parseIsoMs(respStep.created_at) : 0;
        if (respAt > lastRespAt) lastRespAt = respAt;
        const respError =
          hasResp && (respStatus === "ERROR" || typeof respStep.error === "string")
            ? oneLine(respStep.error || respStep.content || "Tool error", 180)
            : "";

        // Detect subagent conversation IDs from invoke_subagent tool outputs
        if (toolName === "invoke_subagent" && hasResp && typeof respStep.content === "string") {
          const cidMatch = respStep.content.match(/conversationId["'\s:=]+([0-9a-f-]{8,})/i);
          if (cidMatch) subagentIds.add(cidMatch[1]);
        }

        const item = {
          id: `tx_${e.step_index ?? i}_${cIdx}`,
          stepIndex: Number.isFinite(e.step_index) ? e.step_index : i,
          kind: "tool",
          tool: desc.tool,
          category: desc.category,
          zh: desc.zh,
          en: desc.en,
          detail: desc.detail,
          filePath: desc.filePath,
          command: desc.command,
          change: desc.change || null,
          outputPreview: hasResp ? extractToolOutputPreview(toolName, respStep) : "",
          status: respStatus === "ERROR" ? "error" : hasResp ? "done" : "running",
          startedAt: createdAt,
          endedAt: respAt || createdAt,
          durationMs: respAt && createdAt && respAt >= createdAt ? respAt - createdAt : 0,
          error: respError
        };

        allTurnTimeline.push(item);
        if (inCurrentTurn) {
          timeline.push(item);
        }
      }

      if (inCurrentTurn) {
        // Compute exact step duration: from previous step boundary to end of this step
        const stepDurationMs =
          prevTurnStepTs > 0 && createdAt >= prevTurnStepTs
            ? Math.max(createdAt - prevTurnStepTs, lastRespAt - createdAt)
            : lastRespAt > createdAt
              ? lastRespAt - createdAt
              : 0;
        const nextBoundary = Math.max(createdAt, lastRespAt);
        if (nextBoundary > prevTurnStepTs) prevTurnStepTs = nextBoundary;

        const rawThinking = typeof e.thinking === "string" ? e.thinking.trim() : "";
        if (rawThinking) {
          const summary = extractThinkingSummary(rawThinking);
          if (summary) {
            latestThinking = summary;
            latestThinkingAt = createdAt;
          }
          const headingMatches = [...rawThinking.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)];
          const heading = headingMatches.length > 0 ? oneLine(headingMatches[headingMatches.length - 1][1], 96) : "";
          const paragraphs = rawThinking
            .split(/\n{2,}/)
            .map((p) => p.replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .slice(0, 12);
          thinkingEntries.push({
            id: `think_${e.step_index ?? i}`,
            stepIndex: Number.isFinite(e.step_index) ? e.step_index : i,
            createdAt,
            durationMs: stepDurationMs,
            tokens: {
              input: stepIn,
              cacheRead: stepCache,
              output: stepOut,
              context: stepIn + stepCache
            },
            heading,
            summary: summary || oneLine(rawThinking, 120),
            paragraphs,
            fullText: rawThinking.slice(0, 2400),
            nextActions: thoughtActions.slice(0, 6),
            isFinalResponse: calls.length === 0
          });
        }
      } else if (typeof e.thinking === "string" && e.thinking.trim()) {
        const summary = extractThinkingSummary(e.thinking.trim());
        if (summary) {
          latestThinking = summary;
          latestThinkingAt = createdAt;
        }
      }
    }
  }

  // Infer status from transcript tail alone (hook state overrides this with fresher real-time state!)
  const lastStepInfo = lastStep
    ? {
        type: String(lastStep.type || ""),
        status: String(lastStep.status || ""),
        hasToolCalls: Array.isArray(lastStep.tool_calls) && lastStep.tool_calls.length > 0,
        errorText: oneLine(lastStep.error || lastStep.content || "", 200),
        retryable: isRetryableApiError(lastStep.error || lastStep.content || "", lastStep.type, lastStep.status)
      }
    : null;
  const { inferredPhase, lastError } = inferPhaseFromLastStep(lastStepInfo, Math.max(0, Date.now() - stat.mtimeMs));

  const parsed = {
    transcriptPath: filePath,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    totalSteps: entries.length,
    turnCount,
    model,
    title: firstUserPrompt || lastUserPrompt || "",
    lastUserPrompt,
    currentTurnStartedAt,
    latestFocus,
    latestFocusAt,
    focusMilestones: focusMilestones.slice(-16),
    steps: latestSteps,
    stepsUpdatedAt: latestStepsAt,
    latestThinking,
    latestThinkingAt,
    thinkingEntries: thinkingEntries.slice(-40),
    lastStepInfo,
    inferredPhase,
    lastError,
    timeline: timeline.slice(-120),
    allTimelineCount: allTurnTimeline.length,
    metrics: {
      toolCalls: timeline.length,
      filesRead: [...filesRead],
      filesEdited: [...filesEdited],
      commandCount,
      inputTokens: (lastInputTokens || 0) + (lastCacheReadTokens || 0) || totalInputTokens,
      outputTokens: totalOutputTokens,
      cacheReadTokens: lastCacheReadTokens || totalCacheReadTokens,
      turnInputTokens,
      turnOutputTokens,
      turnCacheReadTokens
    },
    subagentIds: [...subagentIds]
  };

  transcriptCache.set(filePath, { key: cacheKey, parsed });
  if (transcriptCache.size > MAX_CACHE_ENTRIES) {
    transcriptCache.delete(transcriptCache.keys().next().value);
  }
  return parsed;
}
