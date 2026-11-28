import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";

const $ = (id) => document.getElementById(id);

const PHASE_META = {
  idle: { zh: "等待任务", cls: "idle" },
  thinking: { zh: "思考与规划中", cls: "thinking" },
  running_tool: { zh: "正在执行工具", cls: "running" },
  waiting_user: { zh: "等待用户输入", cls: "waiting" },
  finalizing: { zh: "整理回复中", cls: "thinking" },
  done: { zh: "已完成", cls: "done" },
  error: { zh: "执行异常", cls: "error" },
  canceled: { zh: "已取消", cls: "idle" }
};

const CAT_LABELS = {
  read: "读取",
  edit: "编辑",
  command: "命令",
  search: "搜索",
  agent: "代理",
  browser: "浏览",
  wait: "交互",
  tool: "工具"
};

let lastData = null;
let targetConvId = "";
let lockedTurnStartedAt = 0;
let finishedAtMs = 0;
let autoRefresh = true;
let showAllTimeline = false;
let pollTimer = null;
let inFlight = false;
let serverOffsetMs = 0;
const SETTLE_FREEZE_MS = 6000; // Freeze completed turn card after 6s so old turn cards stop polling

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtElapsed(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtShort(ms) {
  const n = Math.max(0, Number(ms) || 0);
  if (n < 1000) return `${Math.round(n)}ms`;
  if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
  const m = Math.floor(n / 60000);
  const s = Math.round((n % 60000) / 1000);
  return `${m}m${s}s`;
}

function fmtTokens(n) {
  const v = Number(n || 0);
  if (!v) return "--";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(v);
}

function updateTimers() {
  const snap = lastData?.snapshot;
  if (!snap) return;
  const now = Date.now() + serverOffsetMs;
  const phase = snap.phase || "idle";
  const busy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";
  if (snap.turnStartedAt > 0) {
    const endTs = busy ? now : snap.turnEndedAt || snap.updatedAt || now;
    $("w-timer").textContent = fmtElapsed(endTs - snap.turnStartedAt);
  }
  document.querySelectorAll(".w-active-row[data-started]").forEach((row) => {
    const started = Number(row.dataset.started || 0);
    if (started > 0) {
      const el = row.querySelector(".w-active-dur");
      if (el) el.textContent = fmtShort(now - started);
    }
  });
}

function render(data, { isInitial = false } = {}) {
  if (!data || typeof data !== "object") return;
  const incomingSnap = data.snapshot || {};
  const incomingTurnStart = Number(incomingSnap.turnStartedAt || 0);

  if (isInitial && incomingTurnStart > 0) {
    lockedTurnStartedAt = incomingTurnStart;
  }

  // If a newer turn has started in the same conversation, freeze this historical card cleanly
  if (!isInitial && lockedTurnStartedAt > 0 && incomingTurnStart > lockedTurnStartedAt + 1000) {
    autoRefresh = false;
    clearTimeout(pollTimer);
    if (lastData) {
      $("w-live-btn").textContent = "✓ 历史快照";
      $("w-live-btn").classList.remove("is-on");
    }
    return;
  }

  lastData = data;
  if (data.activeConversationId) targetConvId = data.activeConversationId;
  if (Number.isFinite(data.serverTime)) serverOffsetMs = data.serverTime - Date.now();

  const snap = incomingSnap;
  const phase = snap.phase || "idle";
  const meta = PHASE_META[phase] || PHASE_META.idle;
  const busy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";
  const terminal = phase === "done" || phase === "error" || phase === "canceled";

  if (terminal) {
    if (!finishedAtMs) finishedAtMs = Date.now();
    if (autoRefresh && Date.now() - finishedAtMs >= SETTLE_FREEZE_MS) {
      autoRefresh = false;
      clearTimeout(pollTimer);
    }
  } else {
    finishedAtMs = 0;
  }

  const root = $("card-root");
  root.className = `w-card is-${meta.cls}`;
  $("w-phase-label").textContent = meta.zh;
  $("w-title").textContent = data.customTitle || "实时任务进度";

  // Headline
  const activeTools = Array.isArray(snap.activeTools) ? snap.activeTools : [];
  let headline = "";
  if (activeTools.length > 0) {
    headline = activeTools[0].zh || activeTools[0].en;
  } else if (snap.focus) {
    headline = snap.focus;
  } else if (phase === "thinking") {
    headline = snap.thinking || "正在分析上下文并规划下一步…";
  } else if (phase === "done") {
    headline = "本轮任务已执行完成";
  } else if (phase === "error") {
    headline = snap.lastError || "任务执行出现异常";
  } else {
    headline = "正在等待任务更新…";
  }
  $("w-headline").textContent = headline;

  // Active tools strip
  const activeBox = $("w-active-box");
  if (activeTools.length > 0) {
    activeBox.classList.remove("hidden");
    activeBox.innerHTML = activeTools
      .map(
        (tool) => `
      <div class="w-active-row" data-started="${tool.startedAt || 0}">
        <span class="w-spin"></span>
        <span class="w-active-name" title="${esc(tool.detail || tool.zh)}">${esc(tool.zh || tool.en)}</span>
        <span class="w-active-dur">${fmtShort(tool.elapsedMs || 0)}</span>
      </div>`
      )
      .join("");
  } else {
    activeBox.classList.add("hidden");
    activeBox.innerHTML = "";
  }

  // Steps + progress bar
  const steps = Array.isArray(snap.steps) ? snap.steps : [];
  const stepsWrap = $("w-steps-wrap");
  if (steps.length > 0) {
    stepsWrap.classList.remove("hidden");
    const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
    const inProg = steps.some((s) => s.status === "in_progress") ? 0.35 : 0;
    const pct = done === steps.length ? 100 : Math.min(99, Math.round(((done + inProg) / steps.length) * 100));
    $("w-progress-text").textContent = `${done}/${steps.length} · ${pct}%`;
    const bar = $("w-progress-fill");
    bar.style.width = `${pct}%`;
    bar.classList.toggle("is-done", done === steps.length);

    $("w-steps-list").innerHTML = steps
      .map((s, idx) => {
        const st = s.status || "pending";
        const icon = st === "done" ? "✓" : st === "failed" ? "!" : st === "in_progress" ? "●" : String(idx + 1);
        return `
        <li class="w-step is-${st}">
          <span class="w-step-dot is-${st}">${icon}</span>
          <span class="w-step-text">${esc(s.titleZh || s.title)}</span>
        </li>`;
      })
      .join("");
  } else {
    stepsWrap.classList.add("hidden");
  }

  // Recent operations
  const tl = Array.isArray(snap.timeline) ? snap.timeline.slice().reverse() : [];
  const tlWrap = $("w-tl-wrap");
  if (tl.length > 0) {
    tlWrap.classList.remove("hidden");
    const limit = showAllTimeline ? 16 : 4;
    const visible = tl.slice(0, limit);
    $("w-tl-list").innerHTML = visible
      .map((ev) => {
        const stCls = ev.status === "running" ? "running" : ev.status === "error" ? "error" : "done";
        const cat = CAT_LABELS[ev.category] || "工具";
        return `
        <div class="w-tl-row is-${stCls}">
          <span class="w-tl-cat">${esc(cat)}</span>
          <span class="w-tl-label" title="${esc(ev.detail || ev.zh)}">${esc(ev.zh || ev.en)}</span>
          <span class="w-tl-dur">${fmtShort(ev.durationMs || 0)}</span>
        </div>`;
      })
      .join("");
    const toggleBtn = $("w-tl-more");
    if (tl.length > 4) {
      toggleBtn.classList.remove("hidden");
      toggleBtn.textContent = showAllTimeline ? "收起明细" : `展开更多 (共 ${tl.length} 条)`;
    } else {
      toggleBtn.classList.add("hidden");
    }
  } else {
    tlWrap.classList.add("hidden");
  }

  // Metrics strip
  const m = snap.metrics || {};
  const reads = Array.isArray(m.filesRead) ? m.filesRead.length : 0;
  const edits = Array.isArray(m.filesEdited) ? m.filesEdited.length : 0;
  $("w-metrics").textContent = `工具 ${m.toolCalls || 0} · 读写 ${reads}/${edits} · 命令 ${m.commandCount || 0} · Token ${fmtTokens(m.inputTokens)}`;

  $("w-live-btn").textContent = autoRefresh ? (busy ? "● 实时刷新" : "● 已同步") : terminal ? "✓ 已完成" : "○ 已暂停";
  $("w-live-btn").classList.toggle("is-on", autoRefresh);
  updateTimers();
}

const app = new App({ name: "task-tracker-inline", version: "1.1.0" }, {});

async function pollServer() {
  if (!autoRefresh || inFlight) return;
  const caps = app.getHostCapabilities();
  if (!caps?.serverTools) return;
  inFlight = true;
  try {
    const res = await app.callServerTool({
      name: "poll_progress",
      arguments: targetConvId ? { conversationId: targetConvId } : {}
    });
    if (res?.structuredContent) {
      render(res.structuredContent);
    }
  } catch {
    // Keep last good state if a poll fails transiently
  } finally {
    inFlight = false;
    scheduleNextPoll();
  }
}

function scheduleNextPoll() {
  clearTimeout(pollTimer);
  if (!autoRefresh) return;
  const phase = lastData?.snapshot?.phase || "idle";
  const busy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";
  pollTimer = setTimeout(pollServer, busy ? 1200 : 3200);
}

app.ontoolinput = ({ arguments: args }) => {
  if (args?.conversationId) targetConvId = String(args.conversationId);
  if (args?.title) $("w-title").textContent = String(args.title);
};

app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    render(result.structuredContent, { isInitial: true });
    scheduleNextPoll();
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

$("w-live-btn").addEventListener("click", () => {
  autoRefresh = !autoRefresh;
  if (lastData) render(lastData);
  if (autoRefresh) pollServer();
  else clearTimeout(pollTimer);
});

$("w-refresh-btn").addEventListener("click", () => {
  const prev = autoRefresh;
  autoRefresh = true;
  pollServer().finally(() => {
    autoRefresh = prev;
    if (lastData) render(lastData);
  });
});

$("w-tl-more").addEventListener("click", () => {
  showAllTimeline = !showAllTimeline;
  if (lastData) render(lastData);
});

setInterval(updateTimers, 300);

app.connect().then(() => {
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  scheduleNextPoll();
});
