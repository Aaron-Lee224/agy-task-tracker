#!/usr/bin/env node
/**
 * task-tracker MCP App stdio server (zero runtime dependencies).
 *
 * Tools:
 * - show_progress_card: renders a live, auto-updating progress card inline in the chat window.
 * - poll_progress (app-only): polled by the inline card via app.callServerTool() for live updates.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { getProgressPayload } from "../lib/progress-aggregator.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MCP_APP_EXTENSION_ID = "io.modelcontextprotocol/ui";
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";
export const MCP_APP_RESOURCE_URI = "ui://task-tracker/progress-card.html";
const WIDGET_HTML_PATH = path.join(__dirname, "widget.html");

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05"
]);
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

const TOOLS = [
  {
    name: "show_progress_card",
    title: "显示实时任务进度卡片",
    description:
      "在当前对话窗口最新位置内嵌一张实时自动刷新的任务进度卡片，展示当前执行阶段、步骤进度条、正在运行的工具耗时与操作明细。每轮涉及工具调用的任务都应在第一批工具调用中并行调用一次（同一轮仅调用一次）。",
    inputSchema: {
      type: "object",
      properties: {
        conversationId: {
          type: "string",
          description: "可选，指定要跟踪的对话 ID；留空则自动追踪当前最新活跃对话。"
        },
        title: {
          type: "string",
          description: "可选，卡片标题（建议传入本轮任务的简短中文名称）。"
        }
      },
      additionalProperties: false
    },
    _meta: {
      ui: {
        resourceUri: MCP_APP_RESOURCE_URI
      }
    }
  },
  {
    name: "poll_progress",
    title: "轮询实时任务进度",
    description: "App-only tool called by the inline progress card to fetch live progress updates.",
    inputSchema: {
      type: "object",
      properties: {
        conversationId: {
          type: "string"
        }
      },
      additionalProperties: false
    },
    _meta: {
      ui: {
        visibility: ["app"]
      }
    }
  }
];

function compactPayload(rawPayload, customTitle = "") {
  const snap = rawPayload?.snapshot || {};
  return {
    serverTime: rawPayload?.serverTime || Date.now(),
    activeConversationId: rawPayload?.activeConversationId || "",
    customTitle: typeof customTitle === "string" ? customTitle.trim() : "",
    snapshot: {
      found: Boolean(snap.found),
      conversationId: snap.conversationId || "",
      phase: snap.phase || "idle",
      phaseStartedAt: snap.phaseStartedAt || 0,
      turnStartedAt: snap.turnStartedAt || 0,
      turnEndedAt: snap.turnEndedAt || 0,
      turnCount: snap.turnCount || 0,
      model: snap.model || "",
      title: snap.title || "",
      lastUserPrompt: snap.lastUserPrompt || "",
      focus: snap.focus || "",
      thinking: snap.thinking || "",
      steps: Array.isArray(snap.steps) ? snap.steps.slice(0, 16) : [],
      stepsSource: snap.stepsSource || "none",
      activeTools: Array.isArray(snap.activeTools) ? snap.activeTools.slice(0, 8) : [],
      timeline: Array.isArray(snap.timeline) ? snap.timeline.slice(-24) : [],
      subagents: Array.isArray(snap.subagents) ? snap.subagents.slice(0, 8) : [],
      lastError: snap.lastError || "",
      terminationReason: snap.terminationReason || "",
      metrics: snap.metrics || {},
      updatedAt: snap.updatedAt || Date.now()
    }
  };
}

function summarizeForModel(data) {
  const snap = data.snapshot || {};
  const phaseMap = {
    idle: "等待任务",
    thinking: "思考与规划中",
    running_tool: "正在执行工具",
    waiting_user: "等待用户输入",
    finalizing: "整理回复中",
    done: "已完成",
    error: "执行异常",
    canceled: "已取消"
  };
  const phaseLabel = phaseMap[snap.phase] || snap.phase || "idle";
  const steps = Array.isArray(snap.steps) ? snap.steps : [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  const stepText = steps.length > 0 ? `，进度 ${doneCount}/${steps.length}` : "";
  const focusText = snap.focus ? `（${snap.focus}）` : "";
  return `已在对话窗口嵌入实时任务进度卡片：当前状态「${phaseLabel}」${stepText}${focusText}。卡片会自动刷新后续进展。`;
}

function readWidgetHtml() {
  return fs.readFileSync(WIDGET_HTML_PATH, "utf8");
}

function sendJsonRpc(obj) {
  try {
    process.stdout.write(JSON.stringify(obj) + "\n");
  } catch {}
}

function sendResponse(id, result) {
  sendJsonRpc({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message) {
  sendJsonRpc({ jsonrpc: "2.0", id, error: { code, message } });
}

export function handleRpcMessage(msg, envConvId = process.env.ANTIGRAVITY_CONVERSATION_ID || "") {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { error: { code: -32600, message: "Invalid Request" } };
  }
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;
  if (!hasId) return null; // Notification

  switch (method) {
    case "initialize": {
      const reqProto = typeof params?.protocolVersion === "string" ? params.protocolVersion.trim() : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(reqProto) ? reqProto : DEFAULT_PROTOCOL_VERSION;
      return {
        result: {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
            extensions: {
              [MCP_APP_EXTENSION_ID]: {}
            }
          },
          serverInfo: {
            name: "task-tracker-progress",
            version: "1.1.0"
          }
        }
      };
    }

    case "ping":
      return { result: {} };

    case "tools/list":
      return { result: { tools: TOOLS } };

    case "resources/list":
      return {
        result: {
          resources: [
            {
              uri: MCP_APP_RESOURCE_URI,
              name: "任务进度实时卡片",
              description: "内嵌于对话窗口的实时任务进度可视化卡片",
              mimeType: MCP_APP_MIME_TYPE,
              _meta: { ui: { prefersBorder: true } }
            }
          ]
        }
      };

    case "resources/read": {
      const uri = typeof params?.uri === "string" ? params.uri.trim() : "";
      if (uri !== MCP_APP_RESOURCE_URI) {
        return { error: { code: -32002, message: `Resource not found: ${uri}` } };
      }
      try {
        const html = readWidgetHtml();
        return {
          result: {
            contents: [
              {
                uri: MCP_APP_RESOURCE_URI,
                mimeType: MCP_APP_MIME_TYPE,
                text: html,
                _meta: { ui: { prefersBorder: true } }
              }
            ]
          }
        };
      } catch (err) {
        return { error: { code: -32603, message: `Failed to read widget HTML: ${err?.message || err}` } };
      }
    }

    case "tools/call": {
      const toolName = String(params?.name || "");
      const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
      const requestedConvId = typeof args.conversationId === "string" ? args.conversationId.trim() : "";
      const raw = getProgressPayload(requestedConvId, envConvId, Date.now());
      const data = compactPayload(raw, args.title || "");

      if (toolName === "show_progress_card") {
        return {
          result: {
            content: [{ type: "text", text: summarizeForModel(data) }],
            structuredContent: data
          }
        };
      }
      if (toolName === "poll_progress") {
        return {
          result: {
            content: [{ type: "text", text: JSON.stringify(data) }],
            structuredContent: data
          }
        };
      }
      return { error: { code: -32602, message: `Unknown tool: ${toolName}` } };
    }

    default:
      return { error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  process.stdout.on("error", (err) => {
    if (err && (err.code === "EPIPE" || err.code === "ERR_STREAM_DESTROYED")) return;
  });

  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false
  });

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      sendError(null, -32700, "Parse error");
      return;
    }
    const resp = handleRpcMessage(msg);
    if (!resp) return;
    if (resp.error) {
      sendError(msg.id ?? null, resp.error.code, resp.error.message);
    } else {
      sendResponse(msg.id, resp.result);
    }
  });

  rl.on("close", () => {
    process.exit(0);
  });
}
