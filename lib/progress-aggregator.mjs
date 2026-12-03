import {
  listTrackedConversationStates,
  readConversationState
} from "./state-store.mjs";
import {
  inferPhaseFromLastStep,
  listRecentBrainConversations,
  locateTranscriptPath,
  parseTranscriptFile
} from "./transcript-parser.mjs";
import { shortFileName } from "./tool-labels.mjs";

const STALE_HOOK_ACTIVE_MS = 15 * 60 * 1000; // 15 minutes covers Antigravity 10m SSE idle timeout & retries

function parseStageProgress(title) {
  const m = String(title || "").match(/阶段\s*(\d+)\s*\/\s*(\d+)/);
  if (!m) return null;
  const current = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isFinite(current) || !Number.isFinite(total) || total < 1 || total > 12 || current < 1 || current > total) {
    return null;
  }
  return { current, total };
}

function buildStepsFromMilestones(milestones, phase) {
  const isTerminalDone = phase === "done";
  const isTerminalErr = phase === "error";

  // Check if milestones carry explicit `阶段 k/N` markers so denominator N matches main chat 1:1
  let maxTotal = 0;
  const byIndex = new Map(); // 1-based stage index -> title
  for (const m of milestones) {
    const parsed = parseStageProgress(m.title);
    if (parsed) {
      if (parsed.total > maxTotal) maxTotal = parsed.total;
      byIndex.set(parsed.current, m.title);
    }
  }

  if (maxTotal >= 2 && byIndex.size > 0) {
    const highestSeen = Math.max(...byIndex.keys());
    const out = [];
    for (let idx = 1; idx <= maxTotal; idx++) {
      const title = byIndex.get(idx);
      let status = "pending";
      if (isTerminalDone) {
        status = "done";
      } else if (idx < highestSeen) {
        status = "done";
      } else if (idx === highestSeen) {
        status = isTerminalErr ? "failed" : "in_progress";
      }
      out.push({
        titleZh: title || `阶段 ${idx}/${maxTotal} · 待执行`,
        titleEn: title || `Stage ${idx}/${maxTotal} · Pending`,
        status
      });
    }
    return out;
  }

  return milestones.map((m, idx) => {
    const isLast = idx === milestones.length - 1;
    let status = "done";
    if (isLast) {
      status = isTerminalDone ? "done" : isTerminalErr ? "failed" : "in_progress";
    }
    return { titleZh: m.title, titleEn: m.title, status };
  });
}

function inferAutoStages(phase, timeline, hasUserPrompt) {
  const hasRead = timeline.some((e) => e.category === "read" || e.category === "search");
  const hasWork = timeline.some((e) => e.category === "edit" || e.category === "command" || e.category === "agent" || e.category === "browser");
  const hasRunningWork = timeline.some((e) => e.status === "running" && (e.category === "edit" || e.category === "command" || e.category === "agent"));
  const hasRunningRead = timeline.some((e) => e.status === "running" && (e.category === "read" || e.category === "search"));
  const isDone = phase === "done";
  const isErr = phase === "error";
  const isActive = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";

  if (!hasUserPrompt && timeline.length === 0 && !isActive) {
    return [];
  }

  const s1 = hasUserPrompt || timeline.length > 0 || isActive ? "done" : "pending";
  let s2 = "pending";
  if (hasRead) {
    s2 = hasRunningRead ? "in_progress" : "done";
  } else if (hasWork || isDone) {
    s2 = "done";
  } else if (phase === "thinking") {
    s2 = "in_progress";
  }

  let s3 = "pending";
  if (hasWork) {
    s3 = hasRunningWork || (isActive && phase !== "finalizing") ? "in_progress" : isErr ? "failed" : "done";
  } else if (isDone) {
    s3 = "done";
  } else if (s2 === "done" && isActive) {
    s3 = "in_progress";
  }

  let s4 = "pending";
  if (isDone) {
    s4 = "done";
  } else if (isErr) {
    s4 = "failed";
  } else if (phase === "finalizing") {
    s4 = "in_progress";
  }

  return [
    { titleZh: "理解需求与规划", titleEn: "Understand & plan", status: s1 },
    { titleZh: "检索与读取上下文", titleEn: "Inspect codebase & context", status: s2 },
    { titleZh: "执行工具与修改", titleEn: "Execute tools & edits", status: s3 },
    { titleZh: "验证并输出结论", titleEn: "Verify & respond", status: s4 }
  ];
}

function buildConversationSnapshot(convId, nowMs = Date.now(), depth = 0) {
  const hook = convId ? readConversationState(convId) : null;
  const txPath = locateTranscriptPath(convId, hook?.transcriptPath || "");
  const tx = txPath ? parseTranscriptFile(txPath) : null;

  if (!hook && !tx) {
    return {
      found: false,
      conversationId: convId || "",
      phase: "idle",
      phaseStartedAt: nowMs,
      turnStartedAt: 0,
      turnEndedAt: 0,
      model: "",
      title: "",
      lastUserPrompt: "",
      focus: "",
      thinking: "",
      thinkingEntries: [],
      steps: [],
      stepsSource: "none",
      activeTools: [],
      timeline: [],
      subagents: [],
      lastError: "",
      terminationReason: "",
      metrics: {
        toolCalls: 0,
        filesRead: [],
        filesEdited: [],
        commandCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        totalSteps: 0
      },
      updatedAt: nowMs
    };
  }

  const hookUpdatedAt = Number(hook?.updatedAt || 0);
  const txMtimeMs = Number(tx?.mtimeMs || 0);
  const hookTurnStart = Number(hook?.turnStartedAt || 0);
  const txTurnStart = Number(tx?.currentTurnStartedAt || 0);
  const hookIsActive =
    hook &&
    (hook.phase === "thinking" ||
      hook.phase === "running_tool" ||
      hook.phase === "finalizing" ||
      hook.phase === "waiting_user");

  // Detect when hooks have ALREADY moved into a brand-new user turn whose transcript.jsonl
  // hasn't flushed yet (e.g. during the initial thinking phase before the first planner response).
  // In this window we MUST NOT bleed the previous turn's completed steps/timeline/thinking!
  const hookTurnIsNewer = Boolean(
    hook &&
      hookTurnStart > 0 &&
      (txTurnStart === 0 ||
        hookTurnStart > txTurnStart + 2500 ||
        (Boolean(hook.lastUserInput) &&
          Boolean(tx?.lastUserPrompt) &&
          hook.lastUserInput !== tx.lastUserPrompt &&
          hookUpdatedAt >= txMtimeMs - 2000))
  );

  // Prefer hook phase whenever hooks are actively tracking this conversation (unless stale)
  const txInference = tx?.lastStepInfo
    ? inferPhaseFromLastStep(tx.lastStepInfo, Math.max(0, nowMs - txMtimeMs))
    : { inferredPhase: tx?.inferredPhase || "idle", lastError: tx?.lastError || "", isRetrying: false };

  let phase = "idle";
  let phaseStartedAt = nowMs;
  const hookStale = hookIsActive && nowMs - hookUpdatedAt > STALE_HOOK_ACTIVE_MS && txMtimeMs <= hookUpdatedAt;

  if (hook && !hookStale && (hookTurnIsNewer || hookUpdatedAt >= txMtimeMs - 5000)) {
    phase = hook.phase || "idle";
    phaseStartedAt = hook.phaseStartedAt || hookUpdatedAt || nowMs;
  } else if (hook && hookIsActive && txInference.isRetrying) {
    // Transient API retry logged in transcript without a Stop hook: keep active hook phase
    phase = hook.phase || "thinking";
    phaseStartedAt = hook.phaseStartedAt || hookUpdatedAt || nowMs;
  } else if (tx) {
    phase = txInference.inferredPhase || "idle";
    phaseStartedAt = tx.mtimeMs || nowMs;
  } else if (hook) {
    phase = hookStale ? "idle" : hook.phase || "idle";
    phaseStartedAt = hook.phaseStartedAt || hookUpdatedAt || nowMs;
  }

  // Merge active running tools (from hooks first — they fire BEFORE tool completes!)
  const activeTools = [];
  if (hook?.activeTools && !hookStale && phase !== "done" && phase !== "idle" && phase !== "canceled") {
    for (const tool of Object.values(hook.activeTools)) {
      if (tool && typeof tool === "object") {
        activeTools.push({
          ...tool,
          elapsedMs: Math.max(0, nowMs - (tool.startedAt || nowMs))
        });
      }
    }
  }
  activeTools.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));

  // Merge timeline: never bleed old turn's transcript timeline when hook is already on a newer turn
  const hookEvents = Array.isArray(hook?.events) ? hook.events : [];
  const txTimeline = !hookTurnIsNewer && Array.isArray(tx?.timeline) ? tx.timeline : [];

  let timeline = [];
  if (hookTurnIsNewer || (hookEvents.length > 0 && hookUpdatedAt >= txMtimeMs - 10_000)) {
    // Enrich hook events with command output / diff from transcript when matched
    const txByToolPath = new Map();
    for (const te of txTimeline) {
      const k = `${te.tool}:${te.filePath || te.command || ""}`;
      txByToolPath.set(k, te);
    }
    timeline = hookEvents.map((ev) => {
      const match = txByToolPath.get(`${ev.tool}:${ev.filePath || ev.command || ""}`);
      return {
        ...ev,
        change: ev.change || match?.change || null,
        outputPreview: ev.outputPreview || match?.outputPreview || "",
        durationMs:
          ev.status === "running"
            ? Math.max(0, nowMs - (ev.startedAt || nowMs))
            : Number(ev.durationMs || 0)
      };
    });
  } else if (txTimeline.length > 0) {
    timeline = txTimeline.map((ev) => ({ ...ev }));
    for (const running of activeTools) {
      timeline.push({ ...running, durationMs: running.elapsedMs });
    }
  } else {
    timeline = activeTools.map((t) => ({ ...t, durationMs: t.elapsedMs }));
  }

  // Merge structured steps (explicit update_steps -> current-turn focus milestones -> auto stages)
  const hookSteps = Array.isArray(hook?.liveSteps) ? hook.liveSteps : [];
  const txSteps = !hookTurnIsNewer && Array.isArray(tx?.steps) ? tx.steps : [];
  const hookMilestones = Array.isArray(hook?.focusMilestones) ? hook.focusMilestones : [];
  const txMilestones = !hookTurnIsNewer && Array.isArray(tx?.focusMilestones) ? tx.focusMilestones : [];

  // Merge chronological focus milestones from transcript + fresher hook events (deduplicated)
  let milestones = [];
  if (hookTurnIsNewer) {
    milestones = hookMilestones;
  } else if (hookMilestones.length > 0 || txMilestones.length > 0) {
    const merged = [...txMilestones];
    for (const hm of hookMilestones) {
      if (!merged.some((m) => m.title === hm.title)) {
        merged.push(hm);
      }
    }
    milestones = merged;
  }

  let steps = [];
  let stepsSource = "none";

  if (hookSteps.length > 0 && (hookTurnIsNewer || (hook.liveStepsAt || 0) >= (tx?.stepsUpdatedAt || 0))) {
    steps = hookSteps.map((s) => ({ titleZh: s.title, titleEn: s.title, status: s.status }));
    stepsSource = "explicit";
  } else if (txSteps.length > 0) {
    steps = txSteps.map((s) => ({ titleZh: s.title, titleEn: s.title, status: s.status }));
    stepsSource = "explicit";
  } else if (milestones.length > 0) {
    steps = buildStepsFromMilestones(milestones, phase);
    stepsSource = "auto";
  } else {
    const inferred = inferAutoStages(phase, timeline, Boolean(hook?.lastUserInput || tx?.lastUserPrompt));
    if (inferred.length > 0) {
      steps = inferred;
      stepsSource = "auto";
    }
  }

  // Merge focus banner (never show stale previous-turn focus when hook is on a newer turn)
  const focus = hookTurnIsNewer
    ? hook?.liveFocus || ""
    : (hook?.liveFocus && (hook.liveFocusAt || 0) >= (tx?.latestFocusAt || 0) ? hook.liveFocus : "") ||
      tx?.latestFocus ||
      hook?.liveFocus ||
      "";

  // Metrics
  const filesReadSet = new Set(tx?.metrics?.filesRead || []);
  const filesEditedSet = new Set(tx?.metrics?.filesEdited || []);
  let cmdCount = 0;
  for (const ev of timeline) {
    if (ev.category === "read" && ev.filePath) filesReadSet.add(shortFileName(ev.filePath));
    if (ev.category === "edit" && ev.filePath) filesEditedSet.add(shortFileName(ev.filePath));
    if (ev.category === "command") cmdCount += 1;
  }

  // Gather child subagent snapshots (depth-capped at 1)
  const subagents = [];
  if (depth === 0) {
    const childIds = new Set(tx?.subagentIds || []);
    for (const st of listTrackedConversationStates(30)) {
      if (st.parentConversationId === convId && st.conversationId !== convId) {
        childIds.add(st.conversationId);
      }
    }
    for (const cid of childIds) {
      const childSnap = buildConversationSnapshot(cid, nowMs, 1);
      if (childSnap.found) {
        subagents.push({
          conversationId: cid,
          phase: childSnap.phase,
          focus: childSnap.focus,
          title: childSnap.title || childSnap.lastUserPrompt || cid.slice(0, 8),
          activeTool: childSnap.activeTools[0] || null,
          toolCalls: childSnap.metrics.toolCalls,
          updatedAt: childSnap.updatedAt
        });
      }
    }
  }

  const turnStartedAt =
    (hook?.turnStartedAt && hookUpdatedAt >= txMtimeMs - 15_000 ? hook.turnStartedAt : 0) ||
    tx?.currentTurnStartedAt ||
    hook?.turnStartedAt ||
    0;

  const turnEndedAt =
    phase === "done" || phase === "error" || phase === "canceled"
      ? hook?.turnEndedAt || tx?.mtimeMs || hookUpdatedAt || nowMs
      : 0;

  const resolvedLastError =
    phase === "error"
      ? hook?.lastError || txInference.lastError || tx?.lastError || ""
      : hook?.terminationReason === "ERROR" && hookUpdatedAt >= txMtimeMs - 5000
        ? hook?.lastError || ""
        : "";
  const resolvedTerminationReason =
    phase === "done" || phase === "error" || phase === "canceled"
      ? hook?.terminationReason || ""
      : "";

  return {
    found: true,
    conversationId: convId,
    phase,
    phaseStartedAt,
    turnStartedAt,
    turnEndedAt,
    turnCount: hook?.turnCount || tx?.turnCount || 0,
    invocationNum: hook?.invocationNum || 0,
    model: tx?.model || hook?.modelName || "",
    title: tx?.title || hook?.lastUserInput || "",
    lastUserPrompt: hook?.lastUserInput || tx?.lastUserPrompt || "",
    focus,
    thinking: hookTurnIsNewer ? "" : tx?.latestThinking || "",
    thinkingEntries: hookTurnIsNewer ? [] : Array.isArray(tx?.thinkingEntries) ? tx.thinkingEntries : [],
    steps,
    stepsSource,
    activeTools,
    timeline: timeline.slice(-100),
    subagents,
    lastError: resolvedLastError,
    terminationReason: resolvedTerminationReason,
    metrics: {
      toolCalls: timeline.length,
      filesRead: [...filesReadSet].slice(0, 24),
      filesEdited: [...filesEditedSet].slice(0, 24),
      commandCount: Math.max(cmdCount, tx?.metrics?.commandCount || 0),
      inputTokens: tx?.metrics?.inputTokens || 0,
      outputTokens: tx?.metrics?.outputTokens || 0,
      cacheReadTokens: tx?.metrics?.cacheReadTokens || 0,
      turnInputTokens: tx?.metrics?.turnInputTokens || 0,
      turnOutputTokens: tx?.metrics?.turnOutputTokens || 0,
      turnCacheReadTokens: tx?.metrics?.turnCacheReadTokens || 0,
      totalSteps: tx?.totalSteps || timeline.length
    },
    updatedAt: Math.max(hookUpdatedAt, txMtimeMs, 0) || nowMs
  };
}

export function buildConversationList(nowMs = Date.now(), limit = 20) {
  const map = new Map();

  for (const st of listTrackedConversationStates(limit)) {
    const id = st.conversationId;
    if (!id) continue;
    map.set(id, {
      conversationId: id,
      title: st.lastUserInput || id.slice(0, 8),
      phase: st.phase || "idle",
      isSubagent: Boolean(st.isSubagent),
      updatedAt: Number(st.updatedAt || st._mtimeMs || 0)
    });
  }

  for (const b of listRecentBrainConversations(limit)) {
    const existing = map.get(b.conversationId);
    const tx = parseTranscriptFile(b.transcriptPath);
    const title = tx?.title || existing?.title || b.conversationId.slice(0, 8);
    const updatedAt = Math.max(existing?.updatedAt || 0, b.mtimeMs || 0);
    const txInf = tx?.lastStepInfo
      ? inferPhaseFromLastStep(tx.lastStepInfo, Math.max(0, nowMs - b.mtimeMs))
      : { inferredPhase: tx?.inferredPhase || "idle", isRetrying: false };
    const existingIsActive =
      existing &&
      (existing.phase === "thinking" ||
        existing.phase === "running_tool" ||
        existing.phase === "finalizing" ||
        existing.phase === "waiting_user");
    const phase =
      existing && (existing.updatedAt >= b.mtimeMs - 5000 || (existingIsActive && txInf.isRetrying))
        ? existing.phase
        : txInf.inferredPhase || "idle";
    map.set(b.conversationId, {
      conversationId: b.conversationId,
      title,
      phase,
      isSubagent: existing?.isSubagent || false,
      updatedAt
    });
  }

  return [...map.values()]
    .filter((item) => !item.isSubagent)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit)
    .map((item) => ({
      ...item,
      ageMs: Math.max(0, nowMs - (item.updatedAt || nowMs))
    }));
}

export function getProgressPayload(requestedConvId = "", fallbackConvId = "", nowMs = Date.now()) {
  const conversations = buildConversationList(nowMs, 20);
  const targetId =
    (typeof requestedConvId === "string" && requestedConvId.trim()) ||
    (typeof fallbackConvId === "string" && fallbackConvId.trim()) ||
    conversations[0]?.conversationId ||
    "";

  const snapshot = buildConversationSnapshot(targetId, nowMs, 0);
  return {
    serverTime: nowMs,
    activeConversationId: targetId,
    snapshot,
    conversations
  };
}
