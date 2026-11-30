(() => {
  const POLL_ACTIVE_MS = 350;
  const POLL_IDLE_MS = 650;
  const POLL_HIDDEN_MS = 1500;
  const $ = (id) => document.getElementById(id);

  const I18N = {
    zh: {
      appTitle: "任务进度与思考",
      connected: "实时监听",
      busy: "运行中",
      offline: "重连中...",
      followCurrent: "回到当前",
      timerRunning: "本轮耗时",
      timerDone: "总耗时",
      stepsTitle: "任务进度",
      autoInferred: "自动推断",
      explicitSteps: "任务清单",
      stepsEmpty: "发送任务后，这里会自动展示当前任务进度与阶段清单",
      subagentsTitle: "并行子代理",
      tabThinking: "思考与规划",
      tabOps: "操作明细",
      tlangZh: "中文",
      tlangOrig: "原文",
      tlangEn: "EN",
      translating: "翻译中...",
      translatedBadge: "译文 · 看原文",
      origBadge: "原文 · 看译文",
      retryTranslate: "翻译失败 · 重试",
      thinkingEmpty: "暂无本轮思考与规划记录；模型开始推理后会自动实时呈现",
      timelineEmpty: "暂无工具调用记录",
      liveThinkingTitle: "模型正在深度思考与规划下一步...",
      liveFinalizingTitle: "模型正在汇总结论并组织回复...",
      liveThinkingContextPrefix: "当前关注：",
      liveThinkingLastOpPrefix: "刚完成：",
      thinkStepPrefix: "思考与规划 #",
      thinkFinalReply: "准备输出最终回复",
      thinkNextActions: "规划决策 →",
      expandMore: "点击展开完整思考内容",
      collapseText: "点击收起",
      fltAll: "全部",
      fltEdit: "编辑",
      fltCmd: "命令",
      fltErr: "异常",
      mThoughts: "思考轮次",
      mTools: "工具调用",
      mFiles: "读 / 写文件",
      mTokens: "上下文 Token",
      mTurnTok: "🪙 本轮消耗",
      mIn: "新增入",
      mCache: "缓存",
      mOut: "输出",
      handoffBtn: "📋 交接文档",
      handoffTitle: "📋 任务交接文档",
      handoffLoading: "正在汇总全窗口对话...",
      handoffCopy: "📋 一键复制（粘贴给新窗口）",
      handoffDownload: "⬇️ 下载 .md 文档",
      handoffRefresh: "↻ 刷新",
      handoffCopied: "✅ 已复制到剪贴板！可直接粘贴到新对话窗口继续任务",
      handoffDownloaded: "✅ 已触发下载：",
      handoffCopyErr: "自动复制受限，请按 Ctrl+A / Ctrl+C 从下方文本框手动复制",
      handoffStatsFmt: (s) => `共 ${s.turns} 轮对话 · 改 ${s.filesEdited} 文件 · ${s.chars} 字`,
      updModalTitle: "🔄 检查与自动更新",
      updCurLbl: "当前版本",
      updLatestLbl: "GitHub 最新版",
      updAutoLbl: "检测到新版本时自动静默更新并热重启",
      updCheckBtn: "🔍 立即检查",
      updChecking: "检查中...",
      updApplyBtn: "⬆️ 立即更新到 ",
      updApplying: "更新中...",
      updHasNewBadge: "发现新版",
      updLatestBadge: "已是最新",
      updUpToDate: "✅ 当前已是最新版本",
      updAvailableMsg: (v) => `发现 GitHub 新版本 v${v}，点击上方按钮即可一键更新`,
      updDoneRestart: "✅ 更新完成！正在热重启侧边栏并自动重连...",
      updReconnected: "✅ 侧边栏已热重启到最新版本！",
      updLastCheckFmt: (t) => (t ? `上次检查：${t}` : "尚未检查"),
      updNewPill: (v) => `新版 v${v}`,
      errorTag: "异常",
      inProgressTag: "进行中",
      idleHeadline: "当前暂无进行中的任务",
      doneHeadline: "本轮任务已完成",
      thinkingHeadline: "正在深度思考与规划下一步方案...",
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
      appTitle: "Progress & Thinking",
      connected: "Live",
      busy: "Active",
      offline: "Reconnecting…",
      followCurrent: "Follow Current",
      timerRunning: "Elapsed",
      timerDone: "Total",
      stepsTitle: "Task Progress",
      autoInferred: "Auto Stages",
      explicitSteps: "Checklist",
      stepsEmpty: "Task progress and step checklists appear automatically once a task starts.",
      subagentsTitle: "Subagents",
      tabThinking: "Thinking & Plan",
      tabOps: "Operations",
      tlangZh: "中文",
      tlangOrig: "Orig",
      tlangEn: "EN",
      translating: "Translating…",
      translatedBadge: "Translated · Orig",
      origBadge: "Orig · Translate",
      retryTranslate: "Retry",
      thinkingEmpty: "No thinking entries in this turn yet; reasoning appears here in real time.",
      timelineEmpty: "No tool calls yet",
      liveThinkingTitle: "Model is thinking & planning the next step…",
      liveFinalizingTitle: "Synthesizing results and drafting response…",
      liveThinkingContextPrefix: "Focus: ",
      liveThinkingLastOpPrefix: "Just finished: ",
      thinkStepPrefix: "Reasoning #",
      thinkFinalReply: "Drafting final answer",
      thinkNextActions: "Planned actions →",
      expandMore: "Click to expand full reasoning",
      collapseText: "Click to collapse",
      fltAll: "All",
      fltEdit: "Edits",
      fltCmd: "Cmds",
      fltErr: "Errors",
      mThoughts: "Thoughts",
      mTools: "Tool Calls",
      mFiles: "Read / Edit",
      mTokens: "Context Tokens",
      mTurnTok: "🪙 Turn Usage",
      mIn: "In",
      mCache: "Cache",
      mOut: "Out",
      handoffBtn: "📋 Handoff",
      handoffTitle: "📋 Task Handoff Doc",
      handoffLoading: "Building full-window handoff…",
      handoffCopy: "📋 Copy for New Window",
      handoffDownload: "⬇️ Download .md",
      handoffRefresh: "↻ Refresh",
      handoffCopied: "✅ Copied! Paste directly into a new Antigravity chat window.",
      handoffDownloaded: "✅ Downloaded: ",
      handoffCopyErr: "Clipboard blocked; press Ctrl+A / Ctrl+C from the box below.",
      handoffStatsFmt: (s) => `${s.turns} turns · ${s.filesEdited} files edited · ${s.chars} chars`,
      updModalTitle: "🔄 Plugin Auto-Update",
      updCurLbl: "Current Version",
      updLatestLbl: "GitHub Latest",
      updAutoLbl: "Auto-install & hot-restart when a new version is found",
      updCheckBtn: "🔍 Check Now",
      updChecking: "Checking…",
      updApplyBtn: "⬆️ Update to ",
      updApplying: "Updating…",
      updHasNewBadge: "Update Ready",
      updLatestBadge: "Up to Date",
      updUpToDate: "✅ You are already on the latest version.",
      updAvailableMsg: (v) => `New version v${v} is available on GitHub!`,
      updDoneRestart: "✅ Updated! Hot-restarting sidecar…",
      updReconnected: "✅ Reconnected on the new version!",
      updLastCheckFmt: (t) => (t ? `Last checked: ${t}` : "Not checked yet"),
      updNewPill: (v) => `New v${v}`,
      errorTag: "Error",
      inProgressTag: "Active",
      idleHeadline: "No active task right now",
      doneHeadline: "Current turn completed",
      thinkingHeadline: "Thinking & planning next steps…",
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
    thinkLang: loadSaved("agy_tt_think_lang", "zh"), // zh | original | en
    themeMode: loadSaved("agy_tt_theme", "auto"),
    activeTab: "thinking", // thinking | ops
    filter: "all",
    selectedConvId: "",
    lastHostConvId: "",
    expandedOps: new Set(),
    expandedThoughts: new Set(),
    perCardOrigToggle: new Set(), // thought ids manually toggled to opposite of global thinkLang
    translations: new Map(), // `${targetLang}:${id}` -> { text, status: 'ok'|'loading'|'err', translated }
    lastData: null,
    serverOffsetMs: 0,
    pollTimer: null,
    pollInFlight: false,
    handoffFilename: "handoff.md",
    updateInfo: null
  };

  function loadSaved(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
  }

  function savePref(key, val) {
    try { localStorage.setItem(key, val); } catch {}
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
      state.themeMode === "dark" ? "dark" :
      state.themeMode === "light" ? "light" :
      detectHostDark() ? "dark" : "light";
    document.documentElement.dataset.scheme = scheme;
    $("theme-btn").textContent =
      state.themeMode === "auto" ? "Auto" :
      state.themeMode === "dark" ? (state.lang === "zh" ? "深色" : "Dark") :
      (state.lang === "zh" ? "浅色" : "Light");
  }

  function applyStaticLabels() {
    $("app-title").textContent = t("appTitle");
    $("lang-btn").textContent = state.lang === "zh" ? "EN" : "中文";
    $("conv-follow-btn").textContent = t("followCurrent");
    $("steps-title").textContent = t("stepsTitle");
    $("steps-empty").textContent = t("stepsEmpty");
    $("subagents-title").textContent = t("subagentsTitle");
    $("tab-thinking-label").textContent = t("tabThinking");
    $("tab-ops-label").textContent = t("tabOps");
    $("tlang-zh").textContent = t("tlangZh");
    $("tlang-orig").textContent = t("tlangOrig");
    $("tlang-en").textContent = t("tlangEn");
    $("thinking-empty").textContent = t("thinkingEmpty");
    $("timeline-empty").textContent = t("timelineEmpty");
    $("flt-all").textContent = t("fltAll");
    $("flt-edit").textContent = t("fltEdit");
    $("flt-cmd").textContent = t("fltCmd");
    $("flt-err").textContent = t("fltErr");
    $("lbl-m-thoughts").textContent = t("mThoughts");
    $("lbl-m-tools").textContent = t("mTools");
    $("lbl-m-files").textContent = t("mFiles");
    $("lbl-m-tokens").textContent = t("mTokens");
    $("lbl-m-turn-tok").textContent = t("mTurnTok");
    $("lbl-m-in").textContent = t("mIn");
    $("lbl-m-cache").textContent = t("mCache");
    $("lbl-m-out").textContent = t("mOut");
    $("handoff-open-btn").textContent = t("handoffBtn");
    $("handoff-modal-title").textContent = t("handoffTitle");
    $("handoff-copy-btn").textContent = t("handoffCopy");
    $("handoff-download-btn").textContent = t("handoffDownload");
    $("handoff-refresh-btn").textContent = t("handoffRefresh");
    $("update-modal-title").textContent = t("updModalTitle");
    $("lbl-upd-cur").textContent = t("updCurLbl");
    $("lbl-upd-latest").textContent = t("updLatestLbl");
    $("lbl-upd-auto").textContent = t("updAutoLbl");
    $("update-check-btn").textContent = t("updCheckBtn");
    if (state.updateInfo) renderUpdateUi(state.updateInfo);
    $("error-tag").textContent = t("errorTag");
    applyTheme();
  }

  function applyActiveTab() {
    const isThinking = state.activeTab === "thinking";
    $("tab-thinking").classList.toggle("is-active", isThinking);
    $("tab-ops").classList.toggle("is-active", !isThinking);
    $("panel-thinking").classList.toggle("hidden", !isThinking);
    $("panel-ops").classList.toggle("hidden", isThinking);
    $("think-lang-bar").classList.toggle("hidden", !isThinking);
    $("ops-filter-bar").classList.toggle("hidden", isThinking);
  }

  function applyThinkLangButtons() {
    document.querySelectorAll(".think-lang-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tlang === state.thinkLang);
    });
  }

  function looksAlreadyTarget(text, targetLang) {
    const s = String(text || "");
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (s.match(/[A-Za-z]/g) || []).length;
    if (targetLang === "zh") return cjk >= 4 && cjk * 3 >= latin;
    if (targetLang === "en") return latin >= 4 && cjk === 0;
    return true;
  }

  async function requestTranslations(entries, targetLang) {
    if (targetLang !== "zh" && targetLang !== "en") return;
    const toFetch = [];
    for (const entry of entries) {
      const sourceText = entry.fullText || (Array.isArray(entry.paragraphs) ? entry.paragraphs.join("\n\n") : entry.summary || "");
      if (!sourceText.trim() || looksAlreadyTarget(sourceText, targetLang)) continue;
      const cacheKey = `${targetLang}:${entry.id}`;
      const cur = state.translations.get(cacheKey);
      if (cur && (cur.status === "ok" || cur.status === "loading" || cur.status === "err")) continue;
      state.translations.set(cacheKey, { text: "", status: "loading", translated: false });
      toFetch.push({ id: entry.id, text: sourceText });
      if (entry.heading && !looksAlreadyTarget(entry.heading, targetLang)) {
        const hKey = `${targetLang}:h:${entry.id}`;
        if (!state.translations.has(hKey)) {
          state.translations.set(hKey, { text: "", status: "loading", translated: false });
          toFetch.push({ id: `h:${entry.id}`, text: entry.heading });
        }
      }
    }
    if (toFetch.length === 0) return;
    try {
      const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
      const res = await fetcher("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLang, items: toFetch.slice(0, 12) })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const map = data?.results || {};
      for (const item of toFetch.slice(0, 12)) {
        const r = map[item.id];
        const cacheKey = `${targetLang}:${item.id}`;
        if (r && r.ok && typeof r.text === "string" && r.text.trim()) {
          state.translations.set(cacheKey, { text: r.text.trim(), status: "ok", translated: Boolean(r.translated) });
        } else {
          state.translations.set(cacheKey, { text: "", status: "err", translated: false });
        }
      }
    } catch {
      for (const item of toFetch.slice(0, 12)) {
        state.translations.set(`${targetLang}:${item.id}`, { text: "", status: "err", translated: false });
      }
    }
    if (state.lastData) renderSnapshot(state.lastData);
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
      return `${hrs}:${String(mins % 60).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatDurationShort(ms) {
    const n = Math.max(0, Number(ms) || 0);
    if (n < 1000) return `${Math.round(n)}ms`;
    if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
    return `${Math.floor(n / 60000)}m${Math.round((n % 60000) / 1000)}s`;
  }

  function formatClock(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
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
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await fetcher("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: conversationId || "" })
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

  function patchHtmlPreserveScroll(container, html) {
    if (container.dataset.lastHtml === html) return;
    const saved = new Map();
    container.querySelectorAll("[data-scroll-key]").forEach((el) => {
      if (el.scrollTop > 0 || el.scrollLeft > 0) {
        saved.set(el.dataset.scrollKey, { top: el.scrollTop, left: el.scrollLeft });
      }
    });
    container.innerHTML = html;
    container.dataset.lastHtml = html;
    if (saved.size > 0) {
      container.querySelectorAll("[data-scroll-key]").forEach((el) => {
        const pos = saved.get(el.dataset.scrollKey);
        if (pos) {
          el.scrollTop = pos.top;
          el.scrollLeft = pos.left;
        }
      });
    }
  }

  function renderThinkingFeed(snap, phase) {
    const entries = Array.isArray(snap.thinkingEntries) ? snap.thinkingEntries : [];
    $("thinking-count").textContent = String(entries.length);

    // Live Thinking Banner when model is actively reasoning
    const banner = $("live-thinking-banner");
    const isReasoning = phase === "thinking" || phase === "finalizing";
    if (isReasoning) {
      banner.classList.remove("hidden");
      $("live-thinking-title").textContent =
        phase === "finalizing" ? t("liveFinalizingTitle") : t("liveThinkingTitle");
      const lastOp = Array.isArray(snap.timeline) && snap.timeline.length > 0 ? snap.timeline[snap.timeline.length - 1] : null;
      const parts = [];
      if (snap.focus) parts.push(`${t("liveThinkingContextPrefix")}${snap.focus}`);
      if (lastOp) parts.push(`${t("liveThinkingLastOpPrefix")}${state.lang === "zh" ? lastOp.zh : lastOp.en}`);
      $("live-thinking-sub").textContent = parts.join(" · ");
      $("live-thinking-sub").classList.toggle("hidden", parts.length === 0);
    } else {
      banner.classList.add("hidden");
    }

    const listEl = $("thinking-list");
    const emptyEl = $("thinking-empty");
    if (entries.length === 0) {
      emptyEl.classList.toggle("hidden", isReasoning);
      patchHtmlPreserveScroll(listEl, "");
      return;
    }

    emptyEl.classList.add("hidden");
    const reversed = entries.slice().reverse();
    if (state.thinkLang === "zh" || state.thinkLang === "en") {
      void requestTranslations(reversed, state.thinkLang);
    }

    const thinkingHtml = reversed
      .map((entry, revIdx) => {
        const seqNum = entries.length - revIdx;
        const isLatest = revIdx === 0;
        const expanded = state.expandedThoughts.has(entry.id) || isLatest;
        const origParas = Array.isArray(entry.paragraphs) && entry.paragraphs.length > 0
          ? entry.paragraphs
          : [entry.summary || entry.fullText || ""];
        const origFull = entry.fullText || origParas.join("\n\n");

        const wantTarget = state.thinkLang === "zh" || state.thinkLang === "en" ? state.thinkLang : "";
        const cardFlipped = state.perCardOrigToggle.has(entry.id);
        const effectiveTarget = wantTarget
          ? (cardFlipped ? "" : wantTarget)
          : (cardFlipped ? (state.lang === "en" ? "en" : "zh") : "");

        let displayParas = origParas;
        let displayHeading = entry.heading || "";
        let langChipHtml = "";

        if (effectiveTarget && !looksAlreadyTarget(origFull, effectiveTarget)) {
          const tr = state.translations.get(`${effectiveTarget}:${entry.id}`);
          const hTr = state.translations.get(`${effectiveTarget}:h:${entry.id}`);
          if (tr?.status === "ok" && tr.text) {
            displayParas = tr.text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
            if (hTr?.status === "ok" && hTr.text) displayHeading = hTr.text;
            langChipHtml = `<button type="button" class="think-lang-chip is-translated" data-toggle-lang="${escapeHtml(entry.id)}">${escapeHtml(t("translatedBadge"))}</button>`;
          } else if (tr?.status === "loading") {
            langChipHtml = `<span class="think-lang-chip is-loading">${escapeHtml(t("translating"))}</span>`;
          } else if (tr?.status === "err") {
            langChipHtml = `<button type="button" class="think-lang-chip is-err" data-retry-lang="${escapeHtml(entry.id)}" data-retry-target="${effectiveTarget}">${escapeHtml(t("retryTranslate"))}</button>`;
          }
        } else if (wantTarget && cardFlipped && !looksAlreadyTarget(origFull, wantTarget)) {
          langChipHtml = `<button type="button" class="think-lang-chip" data-toggle-lang="${escapeHtml(entry.id)}">${escapeHtml(t("origBadge"))}</button>`;
        } else if (!wantTarget && !looksAlreadyTarget(origFull, state.lang === "en" ? "en" : "zh")) {
          langChipHtml = `<button type="button" class="think-lang-chip" data-toggle-lang="${escapeHtml(entry.id)}">${escapeHtml(t("origBadge"))}</button>`;
        }

        const totalChars = displayParas.reduce((acc, p) => acc + p.length, 0);
        const canToggle = totalChars > 180 || displayParas.length > 2;
        const bodyHtml = displayParas.map((p) => `<p>${escapeHtml(p)}</p>`).join("");
        const actions = Array.isArray(entry.nextActions) ? entry.nextActions : [];
        let actionsHtml = "";
        if (actions.length > 0) {
          actionsHtml = `
            <div class="think-actions">
              <span class="think-actions-lbl">${escapeHtml(t("thinkNextActions"))}</span>
              ${actions
                .map((a) => `<span class="think-action-chip">${escapeHtml(state.lang === "zh" ? a.zh : a.en)}</span>`)
                .join("")}
            </div>`;
        } else if (entry.isFinalResponse) {
          actionsHtml = `
            <div class="think-actions">
              <span class="think-actions-lbl">${escapeHtml(t("thinkNextActions"))}</span>
              <span class="think-action-chip">${escapeHtml(t("thinkFinalReply"))}</span>
            </div>`;
        }
        const durPill = entry.durationMs > 0
          ? `<span class="think-pill is-dur">⏱ ${escapeHtml(formatDurationShort(entry.durationMs))}</span>`
          : "";
        const tok = entry.tokens || {};
        const tokPill = (tok.input > 0 || tok.cacheRead > 0)
          ? `<span class="think-pill is-tok" title="新增输入 / 缓存命中">🪙 ${state.lang === "zh" ? "入" : "in"} ${formatTokens(tok.input)}${tok.cacheRead > 0 ? ` · ${state.lang === "zh" ? "缓" : "cache"} ${formatTokens(tok.cacheRead)}` : ""}</span>`
          : "";
        const outPill = tok.output > 0
          ? `<span class="think-pill is-out">${state.lang === "zh" ? "出" : "out"} ${formatTokens(tok.output)}</span>`
          : "";
        const stepGlyph = entry.isFinalResponse ? "✅" : isLatest ? "🧠" : "💡";
        return `
          <article class="think-card ${isLatest ? "is-latest" : ""}" data-think-id="${escapeHtml(entry.id)}">
            <div class="think-head">
              <span class="think-badge">${stepGlyph} ${escapeHtml(t("thinkStepPrefix"))}${seqNum}</span>
              <div class="think-meta-pills">
                ${langChipHtml}${durPill}${tokPill}${outPill}
                <span class="think-time">${formatClock(entry.createdAt)}</span>
              </div>
            </div>
            ${displayHeading ? `<div class="think-heading">${escapeHtml(displayHeading)}</div>` : ""}
            <div class="think-body ${!expanded && canToggle ? "is-clamped" : ""}">${bodyHtml}</div>
            ${canToggle ? `<div class="think-expand-hint">${escapeHtml(expanded ? t("collapseText") : t("expandMore"))}</div>` : ""}
            ${actionsHtml}
          </article>
        `;
      })
      .join("");
    patchHtmlPreserveScroll(listEl, thinkingHtml);
  }

  function renderSnapshot(data) {
    const snap = data.snapshot || {};
    const phase = snap.phase || "idle";
    const phases = I18N[state.lang].phases;
    const isBusy = phase === "thinking" || phase === "running_tool" || phase === "finalizing" || phase === "waiting_user";

    const pill = $("live-pill");
    pill.className = `live-pill ${phase === "error" ? "is-error" : isBusy ? "is-busy" : "is-live"}`;
    $("live-pill-text").textContent = isBusy ? t("busy") : t("connected");

    const PHASE_GLYPHS = {
      idle: "💤",
      thinking: "🧠",
      running_tool: "⚡",
      waiting_user: "⏳",
      finalizing: "✨",
      done: "✅",
      error: "❌",
      canceled: "⏹️"
    };

    const hero = $("hero-card");
    hero.className = `card hero-card phase-${phase}`;
    const glyphEl = $("phase-glyph");
    if (glyphEl) glyphEl.textContent = PHASE_GLYPHS[phase] || "●";
    $("phase-label").textContent = phases[phase] || phase;
    $("phase-timer").classList.toggle("hidden", !(phase === "thinking" || phase === "finalizing"));

    const modelBadge = $("model-badge");
    if (snap.model) {
      modelBadge.textContent = snap.model;
      modelBadge.classList.remove("hidden");
    } else {
      modelBadge.classList.add("hidden");
    }

    $("timer-label").textContent = isBusy ? t("timerRunning") : t("timerDone");

    // Focus headline
    let headline = "";
    if (snap.focus) {
      headline = snap.focus;
    } else if (snap.activeTools && snap.activeTools.length > 0) {
      const first = snap.activeTools[0];
      headline = state.lang === "zh" ? first.zh : first.en;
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
            </div>`;
        })
        .join("");
    } else {
      activeWrap.classList.add("hidden");
      activeWrap.innerHTML = "";
    }

    // Error banner
    const errBox = $("error-box");
    if (snap.lastError && (phase === "error" || snap.terminationReason === "ERROR")) {
      $("error-text").textContent = snap.lastError;
      errBox.classList.remove("hidden");
    } else {
      errBox.classList.add("hidden");
    }

    // Steps checklist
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
      const pct = doneCount === steps.length ? 100 : Math.min(99, Math.round(((doneCount + inProg) / steps.length) * 100));
      $("steps-progress-text").textContent = `${doneCount} / ${steps.length} · ${pct}%`;
      const bar = $("steps-progress-bar");
      bar.style.width = `${pct}%`;
      bar.classList.toggle("is-complete", doneCount === steps.length);

      const stepsHtml = steps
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
            </li>`;
        })
        .join("");
      patchHtmlPreserveScroll(stepsList, stepsHtml);
    } else {
      stepsEmpty.classList.remove("hidden");
      srcTag.classList.add("hidden");
      $("steps-progress-text").textContent = "0 / 0";
      $("steps-progress-bar").style.width = "0%";
      patchHtmlPreserveScroll(stepsList, "");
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
            ? state.lang === "zh" ? sub.activeTool.zh : sub.activeTool.en
            : sub.focus || pLabel;
          return `
            <div class="subagent-row" data-conv="${escapeHtml(sub.conversationId)}">
              <div class="subagent-main">
                <div class="subagent-title">${escapeHtml(sub.title)}</div>
                <div class="subagent-sub">${escapeHtml(subActivity)}</div>
              </div>
              <span class="tl-status ${sub.phase === "error" ? "error" : sub.phase === "done" ? "done" : "running"}">${escapeHtml(pLabel)}</span>
            </div>`;
        })
        .join("");
    } else {
      subCard.classList.add("hidden");
    }

    // Thinking & Planning Feed
    renderThinkingFeed(snap, phase);

    // Operations Timeline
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
      const tlHtml = filtered
        .map((ev) => {
          const label = state.lang === "zh" ? ev.zh : ev.en;
          const catLabel = cats[ev.category] || cats.tool;
          const stCls = ev.status === "running" ? "running" : ev.status === "error" ? "error" : "done";
          const stText = ev.status === "running" ? t("statusRunning") : ev.status === "error" ? t("statusError") : t("statusDone");
          const expanded = state.expandedOps.has(ev.id);
          const ch = ev.change || null;
          const diffBadge =
            ch && ch.kind === "diff"
              ? `<span class="tl-diff-stat"><span class="tl-diff-add-num">+${ch.added || 0}</span><span class="tl-diff-del-num">-${ch.removed || 0}</span></span>`
              : ch && ch.kind === "write"
                ? `<span class="tl-diff-stat"><span class="tl-diff-add-num">+${ch.lineCount || 0}L</span></span>`
                : "";
          const hasDetails = Boolean(ev.detail || ev.command || ev.filePath || ev.error || ch || ev.outputPreview);
          let detailHtml = "";
          if (expanded && hasDetails) {
            const parts = [];
            if (ev.filePath) {
              parts.push(`<div class="tl-detail-path">📄 ${escapeHtml(ev.filePath)}</div>`);
            } else if (ev.detail && (!ch || ch.kind !== "command")) {
              parts.push(`<div class="tl-detail-path">${escapeHtml(ev.detail)}</div>`);
            }
            if (ch && ch.kind === "diff" && Array.isArray(ch.lines) && ch.lines.length > 0) {
              const rows = ch.lines
                .map((ln) => {
                  const prefix = ln.type === "add" ? "+ " : ln.type === "del" ? "- " : "  ";
                  return `<div class="diff-line is-${ln.type}">${escapeHtml(prefix + ln.text)}</div>`;
                })
                .join("");
              const headText =
                state.lang === "zh"
                  ? `变更内容（+${ch.added || 0} / -${ch.removed || 0} 行${ch.truncated ? " · 已截断" : ""}）`
                  : `Changes (+${ch.added || 0} / -${ch.removed || 0} lines${ch.truncated ? " · truncated" : ""})`;
              parts.push(`<div class="diff-box" data-scroll-key="${escapeHtml(ev.id)}:diff"><div class="diff-box-head">${escapeHtml(headText)}</div>${rows}</div>`);
            } else if (ch && ch.kind === "write" && Array.isArray(ch.lines) && ch.lines.length > 0) {
              const rows = ch.lines.map((ln) => `<div class="diff-line is-add">${escapeHtml("+ " + ln)}</div>`).join("");
              const headText =
                state.lang === "zh"
                  ? `写入内容（共 ${ch.lineCount || ch.lines.length} 行${ch.truncated ? " · 仅展示前 24 行" : ""}）`
                  : `Written content (${ch.lineCount || ch.lines.length} lines${ch.truncated ? " · first 24 shown" : ""})`;
              parts.push(`<div class="diff-box" data-scroll-key="${escapeHtml(ev.id)}:write"><div class="diff-box-head">${escapeHtml(headText)}</div>${rows}</div>`);
            } else if (ch && ch.kind === "command" && ch.fullCommand) {
              parts.push(`<div class="tl-output-box" data-scroll-key="${escapeHtml(ev.id)}:cmd">$ ${escapeHtml(ch.fullCommand)}</div>`);
            }
            if (ev.outputPreview) {
              parts.push(`<div class="tl-output-box" data-scroll-key="${escapeHtml(ev.id)}:out">${escapeHtml(ev.outputPreview)}</div>`);
            }
            if (ev.error) {
              parts.push(`<div class="tl-detail-err">${escapeHtml(ev.error)}</div>`);
            }
            detailHtml = `<div class="tl-detail">${parts.join("")}</div>`;
          }
          return `
            <div class="tl-item is-${stCls}" data-id="${escapeHtml(ev.id)}">
              <div class="tl-head">
                <div class="tl-left">
                  <span class="tl-cat cat-${escapeHtml(ev.category || "tool")}">${escapeHtml(catLabel)}</span>
                  <span class="tl-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
                </div>
                <div class="tl-right">
                  ${diffBadge}
                  <span class="tl-dur">${formatDurationShort(ev.durationMs || 0)}</span>
                  <span class="tl-status ${stCls}">${escapeHtml(stText)}</span>
                </div>
              </div>
              ${detailHtml}
            </div>`;
        })
        .join("");
      patchHtmlPreserveScroll(tlList, tlHtml);
    } else {
      tlEmpty.classList.remove("hidden");
      patchHtmlPreserveScroll(tlList, "");
    }

    // Metrics
    const m = snap.metrics || {};
    $("val-m-thoughts").textContent = String(Array.isArray(snap.thinkingEntries) ? snap.thinkingEntries.length : 0);
    $("val-m-tools").textContent = String(m.toolCalls || 0);
    const readN = Array.isArray(m.filesRead) ? m.filesRead.length : 0;
    const editN = Array.isArray(m.filesEdited) ? m.filesEdited.length : 0;
    $("val-m-files").textContent = `${readN} / ${editN}`;
    $("val-m-tokens").textContent = formatTokens(m.inputTokens);
    $("val-m-in").textContent = formatTokens(m.turnInputTokens);
    $("val-m-cache").textContent = formatTokens(m.turnCacheReadTokens);
    $("val-m-out").textContent = formatTokens(m.turnOutputTokens);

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

    if ((phase === "thinking" || phase === "finalizing") && snap.phaseStartedAt > 0) {
      const thinkDur = formatElapsed(now - snap.phaseStartedAt);
      $("phase-timer").textContent = thinkDur;
      $("live-thinking-timer").textContent = thinkDur;
    }

    document.querySelectorAll(".active-tool-row[data-started]").forEach((row) => {
      const started = Number(row.dataset.started || 0);
      if (started > 0) {
        const timeEl = row.querySelector(".active-tool-time");
        if (timeEl) timeEl.textContent = formatDurationShort(now - started);
      }
    });
  }

  async function pollOnce() {
    if (state.pollInFlight) return;
    state.pollInFlight = true;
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
      nextDelay = 1500;
    } finally {
      state.pollInFlight = false;
      clearTimeout(state.pollTimer);
      state.pollTimer = setTimeout(pollOnce, document.hidden ? POLL_HIDDEN_MS : nextDelay);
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

  document.querySelectorAll(".main-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab || "thinking";
      applyActiveTab();
    });
  });

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter || "all";
      document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
      if (state.lastData) renderSnapshot(state.lastData);
    });
  });

  document.querySelectorAll(".think-lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.thinkLang = btn.dataset.tlang || "zh";
      state.perCardOrigToggle.clear();
      savePref("agy_tt_think_lang", state.thinkLang);
      applyThinkLangButtons();
      if (state.lastData) renderSnapshot(state.lastData);
    });
  });

  $("thinking-list").addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-toggle-lang]");
    if (toggleBtn) {
      e.stopPropagation();
      const id = toggleBtn.dataset.toggleLang;
      if (state.perCardOrigToggle.has(id)) state.perCardOrigToggle.delete(id);
      else state.perCardOrigToggle.add(id);
      if (state.lastData) {
        const entries = state.lastData.snapshot?.thinkingEntries || [];
        const target = state.thinkLang === "original" ? (state.lang === "en" ? "en" : "zh") : state.thinkLang;
        if (target === "zh" || target === "en") {
          const hit = entries.find((item) => item.id === id);
          if (hit) void requestTranslations([hit], target);
        }
        renderSnapshot(state.lastData);
      }
      return;
    }
    const retryBtn = e.target.closest("[data-retry-lang]");
    if (retryBtn) {
      e.stopPropagation();
      const id = retryBtn.dataset.retryLang;
      const target = retryBtn.dataset.retryTarget || "zh";
      state.translations.delete(`${target}:${id}`);
      state.translations.delete(`${target}:h:${id}`);
      if (state.lastData) {
        const hit = (state.lastData.snapshot?.thinkingEntries || []).find((item) => item.id === id);
        if (hit) void requestTranslations([hit], target);
        renderSnapshot(state.lastData);
      }
      return;
    }
    const card = e.target.closest(".think-card");
    if (!card || !card.dataset.thinkId) return;
    const id = card.dataset.thinkId;
    if (state.expandedThoughts.has(id)) state.expandedThoughts.delete(id);
    else state.expandedThoughts.add(id);
    if (state.lastData) renderSnapshot(state.lastData);
  });

  $("timeline-list").addEventListener("click", (e) => {
    // Do not collapse the card when scrolling, dragging scrollbar, or selecting text inside detail/diff boxes
    if (e.target.closest(".tl-detail")) return;
    const item = e.target.closest(".tl-item");
    if (!item || !item.dataset.id) return;
    const id = item.dataset.id;
    if (state.expandedOps.has(id)) state.expandedOps.delete(id);
    else state.expandedOps.add(id);
    if (state.lastData) renderSnapshot(state.lastData);
  });

  $("subagents-list").addEventListener("click", (e) => {
    const row = e.target.closest(".subagent-row");
    if (!row || !row.dataset.conv) return;
    state.selectedConvId = row.dataset.conv;
    pollOnce();
  });

  function showHandoffToast(msg, isErr = false) {
    const el = $("handoff-toast");
    el.textContent = msg;
    el.className = `handoff-toast ${isErr ? "is-err" : ""}`;
    el.classList.remove("hidden");
  }

  async function loadHandoffDocument() {
    $("handoff-stats").textContent = t("handoffLoading");
    $("handoff-toast").classList.add("hidden");
    $("handoff-copy-btn").disabled = true;
    $("handoff-download-btn").disabled = true;
    $("handoff-preview").value = "";
    const convId = state.selectedConvId || getHostConversationId() || state.lastData?.activeConversationId || "";
    try {
      const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
      const res = await fetcher("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: convId, lang: state.lang })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || "Failed to generate handoff");
      state.handoffFilename = data.filename || "handoff.md";
      $("handoff-preview").value = data.markdown || "";
      $("handoff-stats").textContent = t("handoffStatsFmt")(data.stats || { turns: 0, filesEdited: 0, chars: 0 });
      $("handoff-copy-btn").disabled = false;
      $("handoff-download-btn").disabled = false;
    } catch (err) {
      $("handoff-stats").textContent = "Error";
      showHandoffToast(String(err?.message || err), true);
    }
  }

  async function copyHandoffText() {
    const text = $("handoff-preview").value || "";
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showHandoffToast(t("handoffCopied"), false);
        return;
      }
    } catch {}
    // Fallback for restricted iframe clipboard permissions
    try {
      const area = $("handoff-preview");
      area.focus();
      area.select();
      const ok = document.execCommand("copy");
      if (ok) {
        showHandoffToast(t("handoffCopied"), false);
        return;
      }
    } catch {}
    showHandoffToast(t("handoffCopyErr"), true);
  }

  function downloadHandoffFile() {
    const text = $("handoff-preview").value || "";
    if (!text) return;
    const filename = state.handoffFilename || "handoff.md";
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showHandoffToast(`${t("handoffDownloaded")}${filename}`, false);
  }

  $("handoff-open-btn").addEventListener("click", () => {
    $("handoff-modal").classList.remove("hidden");
    void loadHandoffDocument();
  });

  $("handoff-close-btn").addEventListener("click", () => {
    $("handoff-modal").classList.add("hidden");
  });

  $("handoff-modal").addEventListener("click", (e) => {
    if (e.target === $("handoff-modal")) {
      $("handoff-modal").classList.add("hidden");
    }
  });

  $("handoff-refresh-btn").addEventListener("click", () => {
    void loadHandoffDocument();
  });

  $("handoff-copy-btn").addEventListener("click", () => {
    void copyHandoffText();
  });

  $("handoff-download-btn").addEventListener("click", () => {
    downloadHandoffFile();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("handoff-modal").classList.contains("hidden")) {
        $("handoff-modal").classList.add("hidden");
      }
      if (!$("update-modal").classList.contains("hidden")) {
        $("update-modal").classList.add("hidden");
      }
    }
  });

  function showUpdateMsg(msg, isErr = false) {
    const el = $("update-status-msg");
    if (!msg) {
      el.classList.add("hidden");
      return;
    }
    el.textContent = msg;
    el.className = `handoff-toast ${isErr ? "is-err" : ""}`;
    el.classList.remove("hidden");
  }

  function renderUpdateUi(info) {
    if (!info || typeof info !== "object") return;
    state.updateInfo = info;
    const cur = info.currentVersion || "--";
    const latest = info.latestVersion || cur;
    const hasUpdate = Boolean(info.hasUpdate);

    $("version-btn").classList.toggle("has-update", hasUpdate);
    $("version-dot").classList.toggle("hidden", !hasUpdate);
    $("version-label").textContent = hasUpdate ? t("updNewPill")(latest) : `v${cur}`;

    $("val-upd-cur").textContent = `v${cur}`;
    $("val-upd-latest").textContent = `v${latest}`;
    $("update-auto-toggle").checked = Boolean(info.autoInstall);

    const badge = $("update-badge");
    badge.textContent = hasUpdate ? t("updHasNewBadge") : t("updLatestBadge");
    badge.style.background = hasUpdate ? "var(--purple-soft)" : "var(--green-soft)";
    badge.style.color = hasUpdate ? "var(--purple)" : "var(--green)";

    const applyBtn = $("update-apply-btn");
    applyBtn.classList.toggle("hidden", !hasUpdate);
    if (hasUpdate) applyBtn.textContent = `${t("updApplyBtn")}v${latest}`;

    const timeStr = info.lastCheckAt ? formatClock(info.lastCheckAt) : "";
    $("update-meta-foot").textContent = t("updLastCheckFmt")(timeStr);
    if (info.lastError) {
      showUpdateMsg(info.lastError, true);
    } else if (hasUpdate) {
      showUpdateMsg(t("updAvailableMsg")(latest), false);
    }
  }

  async function apiPostJson(url, body = {}) {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function refreshUpdateStatus() {
    try {
      const info = await apiPostJson("/api/update/status", {});
      renderUpdateUi(info);
    } catch {}
  }

  async function checkUpdatesManual() {
    const btn = $("update-check-btn");
    btn.disabled = true;
    btn.textContent = t("updChecking");
    showUpdateMsg("");
    try {
      const info = await apiPostJson("/api/update/check", { fresh: true, mode: "manual" });
      renderUpdateUi(info);
      if (info.ok && !info.hasUpdate) {
        showUpdateMsg(t("updUpToDate"), false);
      }
    } catch (err) {
      showUpdateMsg(String(err?.message || err), true);
    } finally {
      btn.disabled = false;
      btn.textContent = t("updCheckBtn");
    }
  }

  async function applyUpdateNow() {
    const applyBtn = $("update-apply-btn");
    applyBtn.disabled = true;
    applyBtn.textContent = t("updApplying");
    try {
      const res = await apiPostJson("/api/update/apply", {});
      if (!res?.ok) {
        showUpdateMsg(res?.error || "Update failed", true);
        applyBtn.disabled = false;
        if (state.updateInfo) renderUpdateUi(state.updateInfo);
        return;
      }
      if (!res.updated) {
        showUpdateMsg(t("updUpToDate"), false);
        await refreshUpdateStatus();
        return;
      }
      showUpdateMsg(t("updDoneRestart"), false);
      // Wait for Sidecar respawn and reload UI seamlessly
      let attempts = 0;
      const waitRespawn = setInterval(async () => {
        attempts += 1;
        try {
          const info = await apiPostJson("/api/update/status", {});
          if (info?.currentVersion === res.version || attempts >= 8) {
            clearInterval(waitRespawn);
            showUpdateMsg(t("updReconnected"), false);
            setTimeout(() => location.reload(), 600);
          }
        } catch {
          if (attempts >= 20) clearInterval(waitRespawn);
        }
      }, 800);
    } catch (err) {
      showUpdateMsg(String(err?.message || err), true);
      applyBtn.disabled = false;
      if (state.updateInfo) renderUpdateUi(state.updateInfo);
    }
  }

  $("version-btn").addEventListener("click", () => {
    $("update-modal").classList.remove("hidden");
    void refreshUpdateStatus();
  });

  $("update-close-btn").addEventListener("click", () => {
    $("update-modal").classList.add("hidden");
  });

  $("update-modal").addEventListener("click", (e) => {
    if (e.target === $("update-modal")) {
      $("update-modal").classList.add("hidden");
    }
  });

  $("update-check-btn").addEventListener("click", () => {
    void checkUpdatesManual();
  });

  $("update-apply-btn").addEventListener("click", () => {
    void applyUpdateNow();
  });

  $("update-auto-toggle").addEventListener("change", async (e) => {
    try {
      const info = await apiPostJson("/api/update/config", { autoInstall: e.target.checked });
      renderUpdateUi(info);
    } catch {}
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pollOnce();
  });

  applyStaticLabels();
  applyActiveTab();
  applyThinkLangButtons();
  setInterval(updateTimers, 250);
  setInterval(() => {
    if (state.themeMode === "auto") applyTheme();
  }, 4000);
  void refreshUpdateStatus();
  setInterval(refreshUpdateStatus, 5 * 60 * 1000);
  pollOnce();
})();
