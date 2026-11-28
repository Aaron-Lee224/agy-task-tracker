import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildHandoffDocument } from "../../lib/handoff-builder.mjs";
import { getProgressPayload } from "../../lib/progress-aggregator.mjs";
import { translateBatch } from "../../lib/translator.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATIC_FILES = {
  "/styles.css": { file: path.join(__dirname, "styles.css"), contentType: "text/css; charset=utf-8" },
  "/app.js": { file: path.join(__dirname, "app.js"), contentType: "application/javascript; charset=utf-8" }
};

function readStatic(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function getWatchFiles() {
  return [
    __filename,
    path.join(__dirname, "index.html"),
    path.join(__dirname, "styles.css"),
    path.join(__dirname, "app.js"),
    path.resolve(__dirname, "../../lib/progress-aggregator.mjs"),
    path.resolve(__dirname, "../../lib/transcript-parser.mjs"),
    path.resolve(__dirname, "../../lib/tool-labels.mjs"),
    path.resolve(__dirname, "../../lib/state-store.mjs"),
    path.resolve(__dirname, "../../lib/translator.mjs"),
    path.resolve(__dirname, "../../lib/handoff-builder.mjs")
  ];
}

function snapshotMtimes() {
  return getWatchFiles()
    .map((f) => {
      try {
        return String(fs.statSync(f).mtimeMs);
      } catch {
        return "0";
      }
    })
    .join("|");
}

function handleProgressRequest(rawData, defaultConvId = "") {
  const data = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
  const requestedId = typeof data.conversationId === "string" ? data.conversationId.trim() : "";
  return getProgressPayload(requestedId, defaultConvId || "", Date.now());
}

async function handleTranslateRequest(rawData) {
  const data = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
  const targetLang = data.targetLang === "en" ? "en" : "zh";
  const items = Array.isArray(data.items) ? data.items : [];
  return translateBatch(items, targetLang);
}

function handleHandoffRequest(rawData, defaultConvId = "") {
  const data = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
  const requestedId = typeof data.conversationId === "string" ? data.conversationId.trim() : "";
  const lang = data.lang === "en" ? "en" : "zh";
  const resolved = getProgressPayload(requestedId, defaultConvId || "", Date.now());
  const targetId = resolved.activeConversationId || requestedId || defaultConvId || "";
  return buildHandoffDocument(targetId, { lang, nowMs: Date.now() });
}

async function loadSidecarSdk() {
  try {
    return await import("sidecar_sdk");
  } catch (err) {
    // Fallback for Windows where NODE_PATH / ~/.gemini/config/node_modules isn't probed by ESM loader
    try {
      const req = createRequire(import.meta.url);
      const searchPaths = [
        ...(process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter).filter(Boolean) : []),
        path.join(os.homedir(), ".gemini", "config", "node_modules")
      ];
      const resolved = req.resolve("sidecar_sdk", { paths: searchPaths });
      return await import(pathToFileURL(resolved).href);
    } catch (err2) {
      console.error("[task-tracker] failed to load sidecar_sdk:", err?.message || err, "| fallback:", err2?.message || err2);
      return null;
    }
  }
}

async function startWithSidecarSdk() {
  const mod = await loadSidecarSdk();
  const SidecarApp = mod?.SidecarApp;
  const SidecarResponse = mod?.Response;
  if (!SidecarApp) return false;

  const app = new SidecarApp();

  app.page("/", () => {
    const html = readStatic(path.join(__dirname, "index.html"));
    if (SidecarResponse) {
      return new SidecarResponse(html, {
        contentType: "text/html; charset=utf-8",
        status: 200,
        headers: { "Cache-Control": "no-store" }
      });
    }
    return html;
  });

  for (const [route, meta] of Object.entries(STATIC_FILES)) {
    app.api(
      route,
      () => {
        const body = readStatic(meta.file);
        if (SidecarResponse) {
          return new SidecarResponse(body, {
            contentType: meta.contentType,
            status: 200,
            headers: { "Cache-Control": "no-store" }
          });
        }
        return body;
      },
      "GET"
    );
  }

  app.api(
    "/api/progress",
    (rawData) => handleProgressRequest(rawData, app.config?.conversationId || ""),
    "POST"
  );

  app.api(
    "/api/progress",
    (rawData) => handleProgressRequest(rawData, app.config?.conversationId || ""),
    "GET"
  );

  app.api(
    "/api/translate",
    async (rawData) => handleTranslateRequest(rawData),
    "POST"
  );

  app.api(
    "/api/handoff",
    (rawData) => handleHandoffRequest(rawData, app.config?.conversationId || ""),
    "POST"
  );

  // Graceful hot-reload on file update (restart_policy: always respawns with new code)
  const bootSig = snapshotMtimes();
  const watchTimer = setInterval(() => {
    const curSig = snapshotMtimes();
    if (curSig !== bootSig && !curSig.split("|").includes("0")) {
      clearInterval(watchTimer);
      Promise.resolve(app.close?.()).finally(() => process.exit(0));
    }
  }, 5000);
  watchTimer.unref?.();

  process.once("SIGTERM", () => Promise.resolve(app.close?.()).finally(() => process.exit(0)));
  process.once("SIGINT", () => Promise.resolve(app.close?.()).finally(() => process.exit(0)));

  await app.run();
  console.log("[task-tracker] sidecar running via sidecar_sdk");
  return true;
}

export function createStandaloneServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(readStatic(path.join(__dirname, "index.html")));
      return;
    }
    if (url.pathname === "/preload.js") {
      // No-op stub for standalone preview
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end("// standalone preview\n");
      return;
    }
    if (STATIC_FILES[url.pathname]) {
      const meta = STATIC_FILES[url.pathname];
      res.writeHead(200, { "Content-Type": meta.contentType, "Cache-Control": "no-store" });
      res.end(readStatic(meta.file));
      return;
    }
    if (url.pathname === "/api/progress") {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (c) => {
          body += c;
          if (body.length > 65536) req.destroy();
        });
        req.on("end", () => {
          let parsed = {};
          try {
            parsed = body ? JSON.parse(body) : {};
          } catch {}
          const payload = handleProgressRequest(parsed, "");
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify(payload));
        });
        return;
      }
      const convId = url.searchParams.get("conversationId") || "";
      const payload = handleProgressRequest({ conversationId: convId }, "");
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(payload));
      return;
    }
    if (url.pathname === "/api/translate" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => {
        body += c;
        if (body.length > 131072) req.destroy();
      });
      req.on("end", async () => {
        let parsed = {};
        try {
          parsed = body ? JSON.parse(body) : {};
        } catch {}
        try {
          const result = await handleTranslateRequest(parsed);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: err?.message || "translate failed" }));
        }
      });
      return;
    }
    if (url.pathname === "/api/handoff") {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (c) => {
          body += c;
          if (body.length > 65536) req.destroy();
        });
        req.on("end", () => {
          let parsed = {};
          try { parsed = body ? JSON.parse(body) : {}; } catch {}
          const result = handleHandoffRequest(parsed, "");
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify(result));
        });
        return;
      }
      const convId = url.searchParams.get("conversationId") || "";
      const lang = url.searchParams.get("lang") || "zh";
      const result = handleHandoffRequest({ conversationId: convId, lang }, "");
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(result));
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const forceStandalone = process.argv.includes("--standalone") || process.env.TASK_TRACKER_STANDALONE === "1";
  (async () => {
    if (!forceStandalone) {
      const started = await startWithSidecarSdk();
      if (started) return;
    }
    const port = Number(process.env.PORT || 0);
    const server = createStandaloneServer();
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      const bound = typeof addr === "object" && addr ? addr.port : port;
      console.log(`[task-tracker] standalone preview listening on http://127.0.0.1:${bound}`);
    });
  })();
}
