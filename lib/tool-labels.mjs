import path from "node:path";

/**
 * Unquote JSON-encoded string values that appear in transcript.jsonl tool_calls args.
 */
export function unquote(val) {
  if (val == null) return "";
  if (typeof val !== "string") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  const s = val.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      return typeof parsed === "string" ? parsed : String(parsed);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

export function parseArgObject(val) {
  if (!val) return null;
  if (typeof val === "object") return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    try {
      const first = JSON.parse(trimmed);
      if (typeof first === "string") {
        try {
          return JSON.parse(first);
        } catch {
          return first;
        }
      }
      return first;
    } catch {
      return null;
    }
  }
  return null;
}

export function oneLine(text, maxLen = 100) {
  const clean = String(text || "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trimEnd()}…` : clean;
}

export function shortFileName(rawPath) {
  const cleaned = unquote(rawPath).replace(/^file:\/\/\/?/i, "").trim();
  if (!cleaned) return "";
  const normalized = cleaned.replace(/\\/g, "/");
  const base = path.posix.basename(normalized);
  return base || normalized;
}

export function normalizeToolName(rawName) {
  const s = String(rawName || "").trim();
  if (!s) return "";
  // Strip namespace prefixes like "default_api:" or "mcp:"
  const idx = s.lastIndexOf(":");
  return idx >= 0 ? s.slice(idx + 1) : s;
}

/**
 * Categorize a tool into a visual bucket for icons, metrics, and phase labeling.
 */
export function classifyTool(rawName) {
  const name = normalizeToolName(rawName).toLowerCase();
  if (
    name === "read_file" ||
    name === "view_file" ||
    name === "view_file_outline" ||
    name === "view_code_item" ||
    name.includes("read_slices") ||
    name === "list_dir" ||
    name === "find_by_name"
  ) {
    return "read";
  }
  if (
    name === "edit_file" ||
    name === "write_file" ||
    name === "write_to_file" ||
    name === "replace_file_content" ||
    name === "multi_replace_file_content" ||
    name.includes("apply_edits")
  ) {
    return "edit";
  }
  if (
    name === "run_command" ||
    name === "command_status" ||
    name === "send_command_input" ||
    name.includes("run_checks") ||
    name.includes("ctx_execute")
  ) {
    return "command";
  }
  if (
    name === "code_search" ||
    name === "grep_search" ||
    name === "search_web" ||
    name === "read_url_content" ||
    name.includes("batch_search") ||
    name.includes("search")
  ) {
    return "search";
  }
  if (
    name === "invoke_subagent" ||
    name === "send_message" ||
    name === "manage_subagents" ||
    name === "define_subagent" ||
    name === "swarm" ||
    name === "run_workflow"
  ) {
    return "agent";
  }
  if (name === "update_focus" || name === "update_steps") {
    return "meta";
  }
  if (name === "ask_question") {
    return "wait";
  }
  if (name.includes("browser")) {
    return "browser";
  }
  return "tool";
}

const MAX_DIFF_LINES = 40;
const MAX_WRITE_PREVIEW_LINES = 24;

function splitCleanLines(raw) {
  return unquote(raw).replace(/\r\n/g, "\n").split("\n");
}

function buildCompactDiff(beforeRaw, afterRaw) {
  const before = splitCleanLines(beforeRaw);
  const after = splitCleanLines(afterRaw);

  // Trim shared unchanged prefix and suffix lines to spotlight the real change
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const delSlice = before.slice(prefix, before.length - suffix);
  const addSlice = after.slice(prefix, after.length - suffix);
  const lines = [];

  if (prefix > 0) {
    lines.push({ type: "ctx", text: before[prefix - 1] });
  }
  for (const l of delSlice) lines.push({ type: "del", text: l });
  for (const l of addSlice) lines.push({ type: "add", text: l });
  if (suffix > 0) {
    lines.push({ type: "ctx", text: before[before.length - suffix] });
  }

  const truncated = lines.length > MAX_DIFF_LINES;
  return {
    kind: "diff",
    added: addSlice.length,
    removed: delSlice.length,
    lines: truncated ? lines.slice(0, MAX_DIFF_LINES) : lines,
    truncated
  };
}

function buildOperationChange(lower, args) {
  if (lower === "edit_file" || lower === "replace_file_content") {
    const before = args.Target ?? args.TargetContent ?? "";
    const after = args.Replacement ?? args.ReplacementContent ?? "";
    if (String(before || "").trim() || String(after || "").trim()) {
      return buildCompactDiff(before, after);
    }
  } else if (lower === "multi_replace_file_content") {
    const chunks = parseArgObject(args.ReplacementChunks);
    if (Array.isArray(chunks) && chunks.length > 0) {
      const first = chunks[0] || {};
      const diff = buildCompactDiff(first.TargetContent || "", first.ReplacementContent || "");
      if (chunks.length > 1) diff.truncated = true;
      return diff;
    }
  } else if (lower === "write_file" || lower === "write_to_file") {
    const content = args.Content ?? args.CodeContent ?? "";
    const str = unquote(content);
    if (str) {
      const allLines = str.replace(/\r\n/g, "\n").split("\n");
      const truncated = allLines.length > MAX_WRITE_PREVIEW_LINES;
      return {
        kind: "write",
        lineCount: allLines.length,
        lines: (truncated ? allLines.slice(0, MAX_WRITE_PREVIEW_LINES) : allLines).map((l) => l.slice(0, 200)),
        truncated
      };
    }
  } else if (lower === "run_command") {
    const fullCmd = unquote(args.CommandLine || args.command || "").trim();
    if (fullCmd) {
      return {
        kind: "command",
        fullCommand: fullCmd.slice(0, 1200)
      };
    }
  } else if (lower === "read_file" || lower === "view_file") {
    const start = unquote(args.StartLine);
    const end = unquote(args.EndLine);
    if (start || end) {
      return {
        kind: "read",
        range: start && end ? `L${start}-L${end}` : start ? `L${start}+` : `L1-L${end}`
      };
    }
  }
  return null;
}

/**
 * Produce rich bilingual human-readable summaries for a tool call.
 */
export function describeToolCall(rawName, rawArgs = {}) {
  const name = normalizeToolName(rawName);
  const lower = name.toLowerCase();
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  const category = classifyTool(name);

  const filePath = unquote(
    args.Path ||
      args.AbsolutePath ||
      args.TargetFile ||
      args.path ||
      args.file_path ||
      args.DirectoryPath ||
      ""
  );
  const fileName = shortFileName(filePath);
  const cmdLine = oneLine(unquote(args.CommandLine || args.command || ""), 84);
  const toolSummary = oneLine(unquote(args.toolSummary || args.toolAction || ""), 84);
  const query = oneLine(unquote(args.Query || args.query || args.Pattern || ""), 72);

  let zh = "";
  let en = "";
  let detail = "";

  if (lower === "read_file" || lower === "view_file") {
    const start = unquote(args.StartLine);
    const end = unquote(args.EndLine);
    const range = start && end ? ` (L${start}-${end})` : start ? ` (L${start}+)` : "";
    zh = fileName ? `读取文件 ${fileName}${range}` : "读取文件";
    en = fileName ? `Read ${fileName}${range}` : "Read file";
    detail = filePath;
  } else if (lower === "edit_file" || lower === "replace_file_content" || lower === "multi_replace_file_content") {
    zh = fileName ? `编辑文件 ${fileName}` : "编辑代码文件";
    en = fileName ? `Edit ${fileName}` : "Edit file";
    detail = filePath;
  } else if (lower === "write_file" || lower === "write_to_file") {
    zh = fileName ? `写入文件 ${fileName}` : "写入文件";
    en = fileName ? `Write ${fileName}` : "Write file";
    detail = filePath;
  } else if (lower === "run_command") {
    zh = toolSummary ? `执行命令: ${toolSummary}` : cmdLine ? `执行命令: ${cmdLine}` : "执行终端命令";
    en = toolSummary ? `Run: ${toolSummary}` : cmdLine ? `Run: ${cmdLine}` : "Run command";
    detail = cmdLine || toolSummary;
  } else if (lower === "search_web") {
    zh = query ? `网络搜索: ${query}` : "执行网络搜索";
    en = query ? `Web search: ${query}` : "Web search";
    detail = query;
  } else if (lower === "code_search" || lower === "grep_search") {
    zh = query ? `搜索代码: ${query}` : "搜索代码库";
    en = query ? `Search code: ${query}` : "Search codebase";
    detail = query;
  } else if (lower === "find_by_name" || lower === "list_dir") {
    zh = fileName ? `浏览目录 ${fileName}` : "查找项目文件";
    en = fileName ? `List ${fileName}` : "Find files";
    detail = filePath || query;
  } else if (lower === "update_focus") {
    const focus = oneLine(unquote(args.focus || ""), 88);
    zh = focus ? `更新阶段焦点: ${focus}` : "更新当前状态";
    en = focus ? `Focus: ${focus}` : "Update focus";
    detail = focus;
  } else if (lower === "update_steps") {
    const steps = parseArgObject(args.steps);
    if (Array.isArray(steps) && steps.length > 0) {
      const doneCount = steps.filter((s) => s?.status === "done").length;
      const active = steps.find((s) => s?.status === "in_progress");
      zh = active
        ? `进度更新 (${doneCount}/${steps.length}): ${oneLine(active.title, 60)}`
        : `进度更新 (${doneCount}/${steps.length})`;
      en = active
        ? `Steps (${doneCount}/${steps.length}): ${oneLine(active.title, 60)}`
        : `Steps (${doneCount}/${steps.length})`;
      detail = steps.map((s) => `[${s.status}] ${s.title}`).join(" | ");
    } else {
      zh = "更新任务步骤清单";
      en = "Update task steps";
    }
  } else if (lower === "invoke_subagent") {
    const role = oneLine(unquote(args.Role || args.TypeName || ""), 48);
    zh = role ? `启动子代理: ${role}` : "启动子代理执行任务";
    en = role ? `Launch subagent: ${role}` : "Launch subagent";
    detail = oneLine(unquote(args.Prompt || ""), 120);
  } else if (lower === "send_message") {
    zh = "向子代理发送消息";
    en = "Message subagent";
    detail = oneLine(unquote(args.Message || ""), 100);
  } else if (lower === "manage_subagents") {
    const act = unquote(args.Action || "");
    zh = act ? `管理子代理 (${act})` : "管理子代理";
    en = act ? `Manage subagents (${act})` : "Manage subagents";
  } else if (lower === "manage_task") {
    const act = unquote(args.Action || "");
    zh = act ? `管理后台任务 (${act})` : "管理后台任务";
    en = act ? `Manage background task (${act})` : "Manage task";
  } else if (lower === "ask_question") {
    zh = "等待用户确认选项";
    en = "Waiting for user answer";
  } else if (lower === "run_workflow") {
    const desc = oneLine(unquote(args.Description || ""), 72);
    zh = desc ? `运行工作流: ${desc}` : "运行自动化工作流";
    en = desc ? `Workflow: ${desc}` : "Run workflow";
    detail = desc;
  } else {
    if (toolSummary) {
      zh = `${name}: ${toolSummary}`;
      en = `${name}: ${toolSummary}`;
      detail = toolSummary;
    } else if (fileName) {
      zh = `${name} (${fileName})`;
      en = `${name} (${fileName})`;
      detail = filePath;
    } else if (query) {
      zh = `${name}: ${query}`;
      en = `${name}: ${query}`;
      detail = query;
    } else {
      zh = `调用工具 ${name || "unknown"}`;
      en = `Call ${name || "unknown"}`;
    }
  }

  const change = buildOperationChange(lower, args);

  return {
    tool: name,
    category,
    zh,
    en,
    detail,
    filePath: filePath || "",
    command: cmdLine || "",
    change
  };
}

/**
 * Extract the latest bold heading or a clean first/last sentence from a thinking block.
 */
export function extractThinkingSummary(thinking) {
  if (typeof thinking !== "string" || !thinking.trim()) return "";
  const matches = [...thinking.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)];
  if (matches.length > 0) {
    return oneLine(matches[matches.length - 1][1], 110);
  }
  const paragraphs = thinking
    .split(/\n{2,}/)
    .map((p) => oneLine(p, 110))
    .filter((p) => p.length >= 8);
  if (paragraphs.length > 0) {
    return paragraphs[paragraphs.length - 1];
  }
  return oneLine(thinking, 110);
}
