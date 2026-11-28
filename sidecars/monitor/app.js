(() => {
  const POLL_ACTIVE_MS = 750;
  const POLL_IDLE_MS = 1800;
  const $ = (id) => document.getElementById(id);

  const I18N = {
    zh: {
      appTitle: "任务进度",
      connected: "实时监听",
      busy: "执行中",
      offline: "重连中...",
      followCurrent: "回到当前",
      timerRunning: "本轮耗时",
      timerDone: "总耗时",
      stepsTitle: "任务阶段进度",
      autoInferred: "自动推断",
      explicitSteps: "任务清单",
      stepsEmpty: "发送任务后，这里会自动展示执行阶段与步骤清单",
      subagentsTitle: "并行子代理",
      timelineTitle: "实时执行明细",
      timelineEmpty: "暂无工具调用记录",
      fltAll: "全部",
      fltEdit: "编辑",
      fltCmd: "命令",
      fltErr: "异常",
      mTools: "工具调用",
      mFiles: "读 / 写文件",
      mCmds: "终端命令",
      mTokens: "上下文 Token",
      thinkingTag: "思路",
      errorTag: "异常",
      inProgressTag: "进行中",
      idleHeadline: "当前暂无进行中的任务",
      doneHeadline: "本轮任务已完成",
      thinkingHeadline: "正在分析上下文并规划下一步...",
      finalizingHeadline: "正在汇总结果并生成回复...",
      waitingHeadline: "正在等待你的确认或选择...",
      canceledHeadline: "任务已被用户取消",
      errorHeadline: "任务执行遇到错误",
      statusRunning: "运行中",
      statusDone: "完成",
      statusError: "失败",
      phases: {
        idle: "等待任务",
        thinking: "思考与规划中",
        running_tool: "正在执行工具",
        waiting_user: "等待用户输入",
        finalizing: "整理回复中",
        done: "已完成",
        error: "执行异常",
        canceled: "已取消"
      },
      cats: {
        read: "读取",
        edit: "编辑",
        command: "命令",
        search: "搜索",
        agent: "代理",
        browser: "浏览",
        wait: "交互",
        tool: "工具"
      }
    },
    en: {
      appTitle: "Task Tracker",
      connected: "Live",
      busy: "Running",
      offline: "Reconnecting…",
      followCurrent: "Follow Current",
      timerRunning: "Elapsed",
      timerDone: "Total",
      stepsTitle: "Task Progress",
      autoInferred: "Auto Stages",
      explicitSteps: "Checklist",
      stepsEmpty: "Stages and task steps will appear automatically once a task starts.",
      subagentsTitle: "Subagents",
      timelineTitle: "Live Activity",
      timelineEmpty: "No tool calls yet",
      fltAll: "All",
      fltEdit: "Edits",
      fltCmd: "Cmds",
      fltErr: "Errors",
      mTools: "Tool Calls",
      mFiles: "Read / Edit",
      mCmds: "Commands",
      mTokens: "Context Tokens",
      thinkingTag: "Plan",
      errorTag: "Error",
      inProgressTag: "Active",
      idleHeadline: "No active task right now",
      doneHeadline: "Current turn completed",
      thinkingHeadline: "Analyzing context and planning next step…",
      finalizingHeadline: "Synthesizing results and drafting response…",
      waitingHeadline: "Waiting for your input…",
      canceledHeadline: "Task canceled by user",
      errorHeadline: "Execution encountered an error",
      statusRunning: "Running",
      statusDone: "Done",
      statusError: "Error",
      phases: {
        idle: "Idle",
        thinking: "Thinking & Planning",
        running_tool: "Executing Tool",
        waiting_user: "Waiting for User",
        finalizing: "Finalizing",
        done: "Completed",
        error: "Error",
        canceled: "Canceled"
      },
      cats: {
        read: "Read",
        edit: "Edit",
        command: "Cmd",
        search: "Search",
        agent: "Agent",
        browser: "Web",
        wait: "Ask",
        tool: "Tool"
      }
    }
  };

  const state = {
    lang: loadSaved("agy_tt_lang", "zh"),
    themeMode: loadSaved("agy_tt_theme", "auto"), // auto | light | dark
    filter: "all",
    selectedConvId: "",
    lastHostConvId: "",
    expandedIds: new Set(),
    lastData: null,
    serverOffsetMs: 0,
    pollTimer: null
  };

  function loadSaved(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v || fallback;
    } catch {
      return fallback;
    }
  }

  function savePref(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {}
  }

  function t(key) {
    return (I18N[state.lang] || I18N.zh)[key] || key;
  }

  function detectHostDark() {
    try {
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;visibility:hidden;color:var(--background,#f6f7f9)";
      document.documentElement.appendChild(probe);
      const col = getComputedStyle(probe).color;
      probe.remove();
      const nums = (col.match(/[\d.]+/g) || []).map(Number);
      if (nums.length >= 3) {
        const scale = col.startsWith("color(") ? 1 : 255;
        const lum = 0.2126 * (nums[0] / scale) + 0.7152 * (nums[1] / scale) + 0.0722 * (nums[2] / scale);
        return lum < 0.45;
      }
    } catch {}
    return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches || false;
  }

  function applyTheme() {
    const scheme =
      state.themeMode === "dark"
        ? "dark"
        : state.themeMode === "light"
          ? "light"
          : detectHostDark()
            ? "dark"
            : "light";
    document.documentElement.dataset.scheme = scheme;
    $("theme-btn").textContent =
      state.themeMode === "auto" ? "Auto" : state.themeMode === "dark" ? (state.lang === "zh" ? "深色" : "Dark") : state.lang === "zh" ? "浅色" : "Light";
  }

  function applyStaticLabels() {
    $("app-title").textContent = t("appTitle");
    $("lang-btn").textContent = state.lang === "zh" ? "EN" : "中文";
    $("conv-follow-btn").textContent = t("followCurrent");
    $("steps-title").textContent = t("stepsTitle");
    $("steps-empty").textContent = t("stepsEmpty");
    $("subagents-title").textContent = t("subagentsTitle");
    $("timeline-title").textContent = t("timelineTitle");
    $("timeline-empty").textContent = t("timelineEmpty");
    $("flt-all").textContent = t("fltAll");
    $("flt-edit").textContent = t("fltEdit");
    $("flt-cmd").textContent = t("fltCmd");
    $("flt-err").textContent = t("fltErr");
    $("lbl-m-tools").textContent = t("mTools");
    $("lbl-m-files").textContent = t("mFiles");
    $("lbl-m-cmds").textContent = t("mCmds");
    $("lbl-m-tokens").textContent = t("mTokens");
    $("thinking-tag").textContent = t("thinkingTag");
    $("error-tag").textContent = t("errorTag");
    applyTheme();
  }

  function getHostConversationId() {
    try {
      const params = new URLSearchParams(location.search);
      return String(window.sidecar?.conversationId || params.get("conversationId") || "").trim();
    } catch {
      return String(window.sidecar?.conversationId || "").trim();
    }
  }

  function formatElapsed(ms) {
    const clamped = Math.max(0, Number(ms) || 0);
    const totalSec = Math.floor(clamped / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remM = mins % 60;
      return `${hrs}:${String(remM).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatDurationShort(ms) {
    const n = Math.max(0, Number(ms) || 0);
    if (n < 1000) return `${Math.round(n)}ms`;
    if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
    const m = Math.floor(n / 60000);
    const s = Math.round((n % 60000) / 1000);
    return `${m}m${s}s`;
  }

  function formatTokens(n) {
    const v = Number(n || 0);
    if (!v) return "--";
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(v);
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function fetchProgress(conversationId) {
    const payload = { conversationId: conversationId || "" };
    if (window.sidecar?.fetch) {
      const res = await window.sidecar.fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }
    const res = await fetch("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function renderConversations(data, hostConvId) {
    const sel = $("conv-select");
    const convs = Array.isArray(data.conversations) ? data.conversations : [];
    const activeId = data.activeConversationId || "";
    const sig = convs.map((c) => `${c.conversationId}:${c.phase}:${c.title}`).join("|") + "::" + activeId;
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      sel.innerHTML = "";
      const phases = I18N[state.lang].phases;
      if (convs.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = state.lang === "zh" ? "等待对话..." : "Waiting for conversation…";
        sel.appendChild(opt);
      } else {
        for (const c of convs) {
          const opt = document.createElement("option");
          opt.value = c.conversationId;
          const isHost = hostConvId && c.conversationId === hostConvId;
          const tag = phases[c.phase] || c.phase;
          const prefix = isHost ? (state.lang === "zh" ? "[当前] " : "[Current] ") : "";
          opt.textContent = `${prefix}${c.title || c.conversationId.slice(0, 8)} · ${tag}`;
          if (c.conversationId === activeId) opt.selected = true;
          sel.appendChild(opt);
        }
      }
    }
    const showFollow = Boolean(hostConvId && state.selectedConvId && state.selectedConvId !== hostConvId);
    $("conv-follow-btn").classList.toggle("hidden", !showFollow);
  }

  function renderSnapshot(data) {
    const snap = data.snapshot || {};
    const phase = snap.phase || "idle";
    const phases = I18N[state.lang].phases;
    const isBusy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";

    // Live pill
    const pill = $("live-pill");
    pill.className = `live-pill ${phase === "error" ? "is-error" : isBusy ? "is-busy" : "is-live"}`;
    $("live-pill-text").textContent = isBusy ? t("busy") : t("connected");

    // Hero card
    const hero = $("hero-card");
    hero.className = `card hero-card phase-${phase}`;
    $("phase-label").textContent = phases[phase] || phase;

    const modelBadge = $("model-badge");
    if (snap.model) {
      modelBadge.textContent = snap.model;
      modelBadge.classList.remove("hidden");
    } else {
      modelBadge.classList.add("hidden");
    }

    $("timer-label").textContent = isBusy ? t("timerRunning") : t("timerDone");

    // Hero headline
    let headline = "";
    if (snap.activeTools && snap.activeTools.length > 0) {
      const first = snap.activeTools[0];
      headline = state.lang === "zh" ? first.zh : first.en;
    } else if (snap.focus) {
      headline = snap.focus;
    } else if (phase === "thinking") {
      headline = snap.thinking || t("thinkingHeadline");
    } else if (phase === "finalizing") {
      headline = t("finalizingHeadline");
    } else if (phase === "waiting_user") {
      headline = t("waitingHeadline");
    } else if (phase === "done") {
      headline = t("doneHeadline");
    } else if (phase === "error") {
      headline = t("errorHeadline");
    } else if (phase === "canceled") {
      headline = t("canceledHeadline");
    } else {
      headline = t("idleHeadline");
    }
    $("focus-headline").textContent = headline;

    const promptEl = $("prompt-subline");
    if (snap.lastUserPrompt) {
      promptEl.textContent = (state.lang === "zh" ? "目标：" : "Goal: ") + snap.lastUserPrompt;
      promptEl.title = snap.lastUserPrompt;
      promptEl.classList.remove("hidden");
    } else {
      promptEl.classList.add("hidden");
    }

    // Active tools strip
    const activeWrap = $("active-tools-wrap");
    const runningTools = Array.isArray(snap.activeTools) ? snap.activeTools : [];
    if (runningTools.length > 0) {
      activeWrap.classList.remove("hidden");
      activeWrap.innerHTML = runningTools
        .map((tool) => {
          const label = state.lang === "zh" ? tool.zh : tool.en;
          return `
            <div class="active-tool-row" data-started="${tool.startedAt || 0}">
              <div class="active-tool-left">
                <span class="spinner" aria-hidden="true"></span>
                <span class="active-tool-name" title="${escapeHtml(tool.detail || label)}">${escapeHtml(label)}</span>
              </div>
              <span class="active-tool-time">${formatDurationShort(tool.elapsedMs || 0)}</span>
            </div>
          `;
        })
        .join("");
    } else {
      activeWrap.classList.add("hidden");
      activeWrap.innerHTML = "";
    }

    // Thinking insight
    const thinkBox = $("thinking-box");
    if (snap.thinking && snap.thinking !== headline && (isBusy || phase === "done")) {
      $("thinking-text").textContent = snap.thinking;
      thinkBox.classList.remove("hidden");
    } else {
      thinkBox.classList.add("hidden");
    }

    // Error box
    const errBox = $("error-box");
    if (snap.lastError && (phase === "error" || snap.terminationReason === "ERROR")) {
      $("error-text").textContent = snap.lastError;
      errBox.classList.remove("hidden");
    } else {
      errBox.classList.add("hidden");
    }

    // Steps Checklist
    const steps = Array.isArray(snap.steps) ? snap.steps : [];
    const stepsList = $("steps-list");
    const stepsEmpty = $("steps-empty");
    const srcTag = $("steps-source-tag");
    if (steps.length > 0) {
      stepsEmpty.classList.add("hidden");
      srcTag.classList.remove("hidden");
      srcTag.textContent = snap.stepsSource === "explicit" ? t("explicitSteps") : t("autoInferred");
      const doneCount = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
      const inProg = steps.some((s) => s.status === "in_progress") ? 0.35 : 0;
      const pct = Math.min(100, Math.round(((doneCount + inProg) / steps.length) * 100));
      $("steps-progress-text").textContent = `${doneCount} / ${steps.length} · ${pct}%`;
      const bar = $("steps-progress-bar");
      bar.style.width = `${doneCount === steps.length ? 100 : pct}%`;
      bar.classList.toggle("is-complete", doneCount === steps.length);

      stepsList.innerHTML = steps
        .map((s, idx) => {
          const st = s.status || "pending";
          const title = state.lang === "zh" ? s.titleZh || s.title : s.titleEn || s.title;
          const iconChar = st === "done" ? "✓" : st === "failed" ? "!" : st === "skipped" ? "–" : st === "in_progress" ? "●" : String(idx + 1);
          const rowCls = st === "in_progress" ? "is-active" : st === "done" ? "is-done" : st === "failed" ? "is-failed" : "";
          const badge = st === "in_progress" ? `<span class="step-status-tag">${t("inProgressTag")}</span>` : "";
          return `
            <li class="step-row ${rowCls}">
              <span class="step-icon ${st}">${iconChar}</span>
              <span class="step-title">${escapeHtml(title)}</span>
              ${badge}
            </li>
          `;
        })
        .join("");
    } else {
      stepsEmpty.classList.remove("hidden");
      srcTag.classList.add("hidden");
      $("steps-progress-text").textContent = "0 / 0";
      $("steps-progress-bar").style.width = "0%";
      stepsList.innerHTML = "";
    }

    // Subagents
    const subCard = $("subagents-card");
    const subs = Array.isArray(snap.subagents) ? snap.subagents : [];
    if (subs.length > 0) {
      subCard.classList.remove("hidden");
      $("subagents-count").textContent = String(subs.length);
      $("subagents-list").innerHTML = subs
        .map((sub) => {
          const pLabel = phases[sub.phase] || sub.phase;
          const subActivity = sub.activeTool
            ? state.lang === "zh"
              ? sub.activeTool.zh
              : sub.activeTool.en
            : sub.focus || pLabel;
          return `
            <div class="subagent-row" data-conv="${escapeHtml(sub.conversationId)}">
              <div class="subagent-main">
                <div class="subagent-title">${escapeHtml(sub.title)}</div>
                <div class="subagent-sub">${escapeHtml(subActivity)}</div>
              </div>
              <span class="tl-status ${sub.phase === "error" ? "error" : sub.phase === "done" ? "done" : "running"}">${escapeHtml(pLabel)}</span>
            </div>
          `;
        })
        .join("");
    } else {
      subCard.classList.add("hidden");
    }

    // Timeline (newest first so current activity is immediately visible)
    const rawTimeline = Array.isArray(snap.timeline) ? snap.timeline : [];
    const filtered = rawTimeline
      .filter((ev) => {
        if (state.filter === "edit") return ev.category === "edit";
        if (state.filter === "command") return ev.category === "command";
        if (state.filter === "error") return ev.status === "error";
        return true;
      })
      .slice()
      .reverse();

    $("timeline-count").textContent = String(rawTimeline.length);
    const tlList = $("timeline-list");
    const tlEmpty = $("timeline-empty");
    const cats = I18N[state.lang].cats;

    if (filtered.length > 0) {
      tlEmpty.classList.add("hidden");
      tlList.innerHTML = filtered
        .map((ev) => {
          const label = state.lang === "zh" ? ev.zh : ev.en;
          const catLabel = cats[ev.category] || cats.tool;
          const stCls = ev.status === "running" ? "running" : ev.status === "error" ? "error" : "done";
          const stText = ev.status === "running" ? t("statusRunning") : ev.status === "error" ? t("statusError") : t("statusDone");
          const expanded = state.expandedIds.has(ev.id);
          const hasDetails = Boolean(ev.detail || ev.command || ev.filePath || ev.error);
          const detailHtml =
            expanded && hasDetails
              ? `<div class="tl-detail">
                  ${ev.detail ? `<div>${escapeHtml(ev.detail)}</div>` : ""}
                  ${ev.error ? `<div class="tl-detail-err">${escapeHtml(ev.error)}</div>` : ""}
                </div>`
              : "";
          return `
            <div class="tl-item is-${stCls}" data-id="${escapeHtml(ev.id)}">
              <div class="tl-head">
                <div class="tl-left">
                  <span class="tl-cat cat-${escapeHtml(ev.category || "tool")}">${escapeHtml(catLabel)}</span>
                  <span class="tl-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
                </div>
                <div class="tl-right">
                  <span class="tl-dur">${formatDurationShort(ev.durationMs || 0)}</span>
                  <span class="tl-status ${stCls}">${escapeHtml(stText)}</span>
                </div>
              </div>
              ${detailHtml}
            </div>
          `;
        })
        .join("");
    } else {
      tlEmpty.classList.remove("hidden");
      tlList.innerHTML = "";
    }

    // Metrics
    const m = snap.metrics || {};
    $("val-m-tools").textContent = String(m.toolCalls || 0);
    const readN = Array.isArray(m.filesRead) ? m.filesRead.length : 0;
    const editN = Array.isArray(m.filesEdited) ? m.filesEdited.length : 0;
    $("val-m-files").textContent = `${readN} / ${editN}`;
    $("val-m-cmds").textContent = String(m.commandCount || 0);
    $("val-m-tokens").textContent = formatTokens(m.inputTokens);

    updateTimers();
  }

  function updateTimers() {
    const snap = state.lastData?.snapshot;
    if (!snap) return;
    const now = Date.now() + state.serverOffsetMs;
    const phase = snap.phase || "idle";
    const isBusy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";

    if (snap.turnStartedAt > 0) {
      const endTs = isBusy ? now : snap.turnEndedAt || snap.updatedAt || now;
      $("turn-timer").textContent = formatElapsed(endTs - snap.turnStartedAt);
    } else {
      $("turn-timer").textContent = "00:00";
    }

    // Smoothly tick running tool durations
    document.querySelectorAll(".active-tool-row[data-started]").forEach((row) => {
      const started = Number(row.dataset.started || 0);
      if (started > 0) {
        const timeEl = row.querySelector(".active-tool-time");
        if (timeEl) timeEl.textContent = formatDurationShort(now - started);
      }
    });
  }

  async function pollOnce() {
    const hostConv = getHostConversationId();
    if (hostConv && hostConv !== state.lastHostConvId) {
      state.lastHostConvId = hostConv;
      state.selectedConvId = "";
    }
    const targetConv = state.selectedConvId || hostConv || "";

    let nextDelay = POLL_IDLE_MS;
    try {
      const data = await fetchProgress(targetConv);
      state.lastData = data;
      if (Number.isFinite(data.serverTime)) {
        state.serverOffsetMs = data.serverTime - Date.now();
      }
      renderConversations(data, hostConv);
      renderSnapshot(data);
      const p = data.snapshot?.phase || "idle";
      if (p === "thinking" || p === "running_tool" || p === "finalizing" || p === "waiting_user") {
        nextDelay = POLL_ACTIVE_MS;
      }
    } catch {
      const pill = $("live-pill");
      pill.className = "live-pill is-error";
      $("live-pill-text").textContent = t("offline");
      nextDelay = 2500;
    } finally {
      clearTimeout(state.pollTimer);
      state.pollTimer = setTimeout(pollOnce, document.hidden ? 5000 : nextDelay);
    }
  }

  // Event bindings
  $("lang-btn").addEventListener("click", () => {
    state.lang = state.lang === "zh" ? "en" : "zh";
    savePref("agy_tt_lang", state.lang);
    applyStaticLabels();
    if (state.lastData) {
      renderConversations(state.lastData, getHostConversationId());
      renderSnapshot(state.lastData);
    }
  });

  $("theme-btn").addEventListener("click", () => {
    const order = ["auto", "light", "dark"];
    state.themeMode = order[(order.indexOf(state.themeMode) + 1) % order.length];
    savePref("agy_tt_theme", state.themeMode);
    applyTheme();
  });

  $("conv-select").addEventListener("change", (e) => {
    state.selectedConvId = e.target.value || "";
    pollOnce();
  });

  $("conv-follow-btn").addEventListener("click", () => {
    state.selectedConvId = "";
    pollOnce();
  });

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter || "all";
      document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
      if (state.lastData) renderSnapshot(state.lastData);
    });
  });

  $("timeline-list").addEventListener("click", (e) => {
    const item = e.target.closest(".tl-item");
    if (!item) return;
    const id = item.dataset.id;
    if (!id) return;
    if (state.expandedIds.has(id)) {
      state.expandedIds.delete(id);
    } else {
      state.expandedIds.add(id);
    }
    if (state.lastData) renderSnapshot(state.lastData);
  });

  $("subagents-list").addEventListener("click", (e) => {
    const row = e.target.closest(".subagent-row");
    if (!row || !row.dataset.conv) return;
    state.selectedConvId = row.dataset.conv;
    pollOnce();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pollOnce();
  });

  // Boot
  applyStaticLabels();
  setInterval(updateTimers, 250);
  setInterval(() => {
    if (state.themeMode === "auto") applyTheme();
  }, 4000);
  pollOnce();
})();
