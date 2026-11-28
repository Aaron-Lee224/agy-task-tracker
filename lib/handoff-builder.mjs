import fs from "node:fs";
import { readConversationState } from "./state-store.mjs";
import { locateTranscriptPath } from "./transcript-parser.mjs";
import { describeToolCall, normalizeToolName, oneLine, shortFileName } from "./tool-labels.mjs";

const MAX_TRANSCRIPT_BYTES = 12 * 1024 * 1024;
const MAX_HANDOFF_CHARS = 18000;

function extractCleanUserText(rawContent) {
  const text = String(rawContent || "");
  const m = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const body = m ? m[1] : text;
  return body.replace(/\s+/g, " ").trim();
}

function cleanAssistantSummary(rawContent, maxLen = 280) {
  let s = String(rawContent || "").trim();
  if (!s) return "";
  // Strip leading GitHub alert banners so the summary focuses on substance
  s = s
    .split(/\r?\n/)
    .filter((line) => !/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(line))
    .map((line) => line.replace(/^\s*>\s?/, ""))
    .join(" ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1).trimEnd()}…` : s;
}

function formatClockIso(tsMs) {
  const d = new Date(tsMs || Date.now());
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatFileStamp(tsMs) {
  const d = new Date(tsMs || Date.now());
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function readTranscriptEntries(filePath) {
  if (!filePath) return [];
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return [];
  }
  let text = "";
  try {
    if (stat.size <= MAX_TRANSCRIPT_BYTES) {
      text = fs.readFileSync(filePath, "utf8");
    } else {
      const fd = fs.openSync(filePath, "r");
      try {
        const offset = Math.max(0, stat.size - MAX_TRANSCRIPT_BYTES);
        const buf = Buffer.allocUnsafe(stat.size - offset);
        let total = 0;
        while (total < buf.length) {
          const n = fs.readSync(fd, buf, total, buf.length - total, offset + total);
          if (n <= 0) break;
          total += n;
        }
        const raw = buf.subarray(0, total).toString("utf8");
        const nl = raw.indexOf("\n");
        text = nl >= 0 ? raw.slice(nl + 1) : raw;
      } finally {
        try { fs.closeSync(fd); } catch {}
      }
    }
  } catch {
    return [];
  }

  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === "object") out.push(obj);
    } catch {}
  }
  return out;
}

/**
 * Build a complete, structured Markdown handoff document from ALL turns of a conversation
 * so a brand-new Antigravity window can immediately understand the task and continue seamlessly.
 */
export function buildHandoffDocument(convId, { lang = "zh", nowMs = Date.now(), transcriptPath = "" } = {}) {
  const isEn = lang === "en";
  const hook = convId ? readConversationState(convId) : null;
  const txPath = locateTranscriptPath(convId, transcriptPath || hook?.transcriptPath || "");
  const entries = readTranscriptEntries(txPath);

  if (entries.length === 0 && !hook) {
    return {
      ok: false,
      error: isEn ? "No conversation history found for this window." : "未找到该窗口的对话记录，无法生成交接文档。"
    };
  }

  const turns = [];
  let currentTurn = null;
  let model = hook?.modelName || "";
  let lastContextTokens = 0;
  const allEditedFiles = new Map(); // fullPath -> shortName
  const allReadFiles = new Map();
  const allCommands = [];
  const unresolvedErrors = [];

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.model) model = String(e.model);

    if (e.type === "USER_INPUT") {
      const userText = extractCleanUserText(e.content);
      if (!userText) continue;
      currentTurn = {
        index: turns.length + 1,
        createdAt: e.created_at || "",
        userText: oneLine(userText, 240),
        fullUserText: userText.slice(0, 600),
        filesEdited: new Set(),
        commands: [],
        errors: [],
        lastReply: "",
        lastThinking: ""
      };
      turns.push(currentTurn);
      continue;
    }

    if (!currentTurn) {
      currentTurn = {
        index: 1,
        createdAt: e.created_at || "",
        userText: hook?.lastUserInput || (isEn ? "(Initial task)" : "（初始任务）"),
        fullUserText: hook?.lastUserInput || "",
        filesEdited: new Set(),
        commands: [],
        errors: [],
        lastReply: "",
        lastThinking: ""
      };
      turns.push(currentTurn);
    }

    if (e.type === "PLANNER_RESPONSE") {
      const inTok = Number.isFinite(e.input_tokens) ? e.input_tokens : 0;
      const cacheTok = Number.isFinite(e.cache_read_tokens) ? e.cache_read_tokens : 0;
      if (inTok + cacheTok > 0) lastContextTokens = inTok + cacheTok;

      if (typeof e.thinking === "string" && e.thinking.trim()) {
        currentTurn.lastThinking = oneLine(e.thinking, 180);
      }

      const calls = Array.isArray(e.tool_calls) ? e.tool_calls : [];
      if (calls.length === 0 && typeof e.content === "string" && e.content.trim()) {
        currentTurn.lastReply = cleanAssistantSummary(e.content, 300);
      } else if (typeof e.content === "string" && e.content.trim() && !currentTurn.lastReply) {
        currentTurn.lastReply = cleanAssistantSummary(e.content, 200);
      }

      for (let cIdx = 0; cIdx < calls.length; cIdx++) {
        const tc = calls[cIdx];
        if (!tc || !tc.name) continue;
        const toolName = normalizeToolName(tc.name);
        if (toolName === "update_focus" || toolName === "update_steps") continue;
        const desc = describeToolCall(toolName, tc.args || {});

        const respStep = entries[i + 1 + cIdx];
        const failed = Boolean(
          respStep &&
            respStep.type !== "PLANNER_RESPONSE" &&
            respStep.type !== "USER_INPUT" &&
            (respStep.status === "ERROR" || typeof respStep.error === "string")
        );

        if (desc.category === "edit" && desc.filePath) {
          const short = shortFileName(desc.filePath);
          allEditedFiles.set(desc.filePath, short);
          currentTurn.filesEdited.add(short);
        } else if (desc.category === "read" && desc.filePath) {
          allReadFiles.set(desc.filePath, shortFileName(desc.filePath));
        } else if (desc.category === "command") {
          const label = desc.detail || desc.zh;
          if (label) {
            currentTurn.commands.push({ label: oneLine(label, 96), failed });
            allCommands.push({ turn: currentTurn.index, label: oneLine(label, 96), failed });
          }
        }

        if (failed) {
          const errMsg = oneLine(respStep.error || respStep.content || "Tool error", 140);
          currentTurn.errors.push(errMsg);
          unresolvedErrors.push({ turn: currentTurn.index, tool: desc.tool, err: errMsg });
        }
      }
    }
  }

  // Fallback if only hook state exists (no transcript flushed yet)
  if (turns.length === 0 && hook) {
    turns.push({
      index: 1,
      createdAt: new Date(hook.turnStartedAt || nowMs).toISOString(),
      userText: hook.lastUserInput || (isEn ? "(Current task)" : "（当前任务）"),
      fullUserText: hook.lastUserInput || "",
      filesEdited: new Set(),
      commands: [],
      errors: hook.lastError ? [hook.lastError] : [],
      lastReply: hook.liveFocus || "",
      lastThinking: ""
    });
  }

  const workspace = (hook?.workspacePaths && hook.workspacePaths[0]) || hook?.cwd || "";
  const firstGoal = turns[0]?.fullUserText || turns[0]?.userText || "";
  const latestTurn = turns[turns.length - 1] || null;
  const activePhase = hook?.phase || "done";
  const latestFocus = hook?.liveFocus || "";
  const editedList = [...allEditedFiles.keys()];
  const recentCommands = allCommands.slice(-15);
  const recentErrors = unresolvedErrors.slice(-5);

  const lines = [];
  if (isEn) {
    lines.push("# Task Handoff Document");
    lines.push("");
    lines.push("> Paste this document into a new Antigravity conversation window to resume the task seamlessly.");
    lines.push("");
    lines.push("## 1. Session Metadata");
    lines.push(`- **Generated At**: ${formatClockIso(nowMs)}`);
    if (convId) lines.push(`- **Source Conversation**: \`${convId}\``);
    if (workspace) lines.push(`- **Workspace**: \`${workspace}\``);
    if (model) lines.push(`- **Model**: \`${model}\``);
    lines.push(`- **Total Turns**: ${turns.length} | **Files Modified**: ${editedList.length} | **Commands Run**: ${allCommands.length}`);
    if (lastContextTokens > 0) lines.push(`- **Last Context Window**: ~${Math.round(lastContextTokens / 1000)}k tokens`);
    lines.push("");
    lines.push("## 2. Original Goal");
    lines.push(firstGoal || "(Not recorded)");
    lines.push("");
    lines.push("## 3. Full Conversation Timeline");
    for (const turn of turns) {
      lines.push(`### Turn ${turn.index}: ${turn.userText}`);
      if (turn.filesEdited.size > 0) {
        lines.push(`- **Files Touched**: ${[...turn.filesEdited].slice(0, 10).map((f) => `\`${f}\``).join(", ")}`);
      }
      if (turn.commands.length > 0) {
        lines.push(`- **Commands**: ${turn.commands.slice(0, 4).map((c) => `${c.failed ? "[FAIL] " : ""}\`${c.label}\``).join(" · ")}`);
      }
      if (turn.lastReply) {
        lines.push(`- **Outcome**: ${turn.lastReply}`);
      } else if (turn.lastThinking) {
        lines.push(`- **Reasoning**: ${turn.lastThinking}`);
      }
      if (turn.errors.length > 0) {
        lines.push(`- **Errors**: ${turn.errors.slice(0, 2).join(" | ")}`);
      }
      lines.push("");
    }
    if (editedList.length > 0) {
      lines.push("## 4. Modified / Created Files");
      for (const fp of editedList.slice(0, 40)) {
        lines.push(`- \`${fp}\``);
      }
      lines.push("");
    }
    if (recentCommands.length > 0) {
      lines.push("## 5. Recent Key Commands");
      for (const cmd of recentCommands) {
        lines.push(`- [Turn ${cmd.turn}] ${cmd.failed ? "❌" : "✅"} \`${cmd.label}\``);
      }
      lines.push("");
    }
    lines.push("## 6. Current State & Resume Instructions");
    lines.push(`- **Latest Status**: \`${activePhase}\`${latestFocus ? ` — ${latestFocus}` : ""}`);
    if (latestTurn?.userText) lines.push(`- **Most Recent Request**: ${latestTurn.userText}`);
    if (recentErrors.length > 0) {
      lines.push(`- **Recent Warnings/Errors**: ${recentErrors.map((e) => `[T${e.turn} ${e.tool}] ${e.err}`).join(" ; ")}`);
    }
    lines.push("");
    lines.push("**Instruction for the new window**: Review the context and modified files above, verify current workspace state if needed, and continue assisting from the latest status without redoing completed work.");
  } else {
    lines.push("# 任务交接文档（Task Handoff）");
    lines.push("");
    lines.push("> 请将本文档直接粘贴或附带给新开的 Antigravity 对话窗口，新窗口即可快速理解完整上下文并无缝接着干。");
    lines.push("");
    lines.push("## 一、会话基础信息");
    lines.push(`- **生成时间**：${formatClockIso(nowMs)}`);
    if (convId) lines.push(`- **原对话 ID**：\`${convId}\``);
    if (workspace) lines.push(`- **工作区路径**：\`${workspace}\``);
    if (model) lines.push(`- **使用模型**：\`${model}\``);
    lines.push(`- **对话规模**：共 ${turns.length} 轮对话 · 改动 ${editedList.length} 个文件 · 执行 ${allCommands.length} 次命令`);
    if (lastContextTokens > 0) lines.push(`- **上下文体量**：约 ${Math.round(lastContextTokens / 1000)}k tokens`);
    lines.push("");
    lines.push("## 二、原始核心目标");
    lines.push(firstGoal || "（未记录）");
    lines.push("");
    lines.push("## 三、全窗口对话演进脉络");
    for (const turn of turns) {
      lines.push(`### 第 ${turn.index} 轮：${turn.userText}`);
      if (turn.filesEdited.size > 0) {
        lines.push(`- **改动文件**：${[...turn.filesEdited].slice(0, 10).map((f) => `\`${f}\``).join("、")}`);
      }
      if (turn.commands.length > 0) {
        lines.push(`- **关键命令**：${turn.commands.slice(0, 4).map((c) => `${c.failed ? "[失败] " : ""}\`${c.label}\``).join(" · ")}`);
      }
      if (turn.lastReply) {
        lines.push(`- **阶段结论**：${turn.lastReply}`);
      } else if (turn.lastThinking) {
        lines.push(`- **当时思路**：${turn.lastThinking}`);
      }
      if (turn.errors.length > 0) {
        lines.push(`- **遇到异常**：${turn.errors.slice(0, 2).join(" | ")}`);
      }
      lines.push("");
    }
    if (editedList.length > 0) {
      lines.push("## 四、涉及新增 / 修改的文件清单");
      for (const fp of editedList.slice(0, 40)) {
        lines.push(`- \`${fp}\``);
      }
      lines.push("");
    }
    if (recentCommands.length > 0) {
      lines.push("## 五、近期关键命令与验证记录");
      for (const cmd of recentCommands) {
        lines.push(`- [第 ${cmd.turn} 轮] ${cmd.failed ? "❌" : "✅"} \`${cmd.label}\``);
      }
      lines.push("");
    }
    lines.push("## 六、当前状态与接手说明");
    lines.push(`- **最新状态**：\`${activePhase}\`${latestFocus ? ` —— ${latestFocus}` : ""}`);
    if (latestTurn?.userText) lines.push(`- **最近一次诉求**：${latestTurn.userText}`);
    if (recentErrors.length > 0) {
      lines.push(`- **最近报错参考**：${recentErrors.map((e) => `[第${e.turn}轮 ${e.tool}] ${e.err}`).join("；")}`);
    }
    lines.push("");
    lines.push("**给新窗口的接手指令**：请先阅读以上交接背景与改动文件清单，无需重复已完成的工作；按需核对当前工作区最新文件状态后，直接基于最新进展继续推进用户后续需求。");
  }

  let markdown = lines.join("\n").trim() + "\n";
  if (markdown.length > MAX_HANDOFF_CHARS) {
    markdown =
      markdown.slice(0, MAX_HANDOFF_CHARS - 80).trimEnd() +
      (isEn ? "\n\n*(Truncated to keep handoff concise)*\n" : "\n\n*（内容较长已自动精简截断，核心目标、最新轮次与文件清单已保留）*\n");
  }

  const shortId = (convId || "session").slice(0, 8);
  const filename = `handoff-${shortId}-${formatFileStamp(nowMs)}.md`;

  return {
    ok: true,
    conversationId: convId || "",
    filename,
    markdown,
    stats: {
      turns: turns.length,
      filesEdited: editedList.length,
      filesRead: allReadFiles.size,
      commands: allCommands.length,
      chars: markdown.length
    }
  };
}
