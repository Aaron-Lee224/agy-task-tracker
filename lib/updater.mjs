import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { getStateRoot } from "./state-store.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PLUGIN_ROOT = path.resolve(__dirname, "..");

export const REPO_SLUG = "Aaron-Lee224/agy-task-tracker";
export const REPO_URL = `https://github.com/${REPO_SLUG}`;
export const RAW_MANIFEST_URL = `https://raw.githubusercontent.com/${REPO_SLUG}/main/plugin.json`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
export const MAIN_TARBALL_URL = `https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/heads/main`;

const CHECK_TTL_MS = 6 * 60 * 60 * 1000; // 6h auto-check interval
const REQUEST_TIMEOUT_MS = 10000;

const RUNTIME_ENTRIES = [
  "plugin.json",
  "hooks.json",
  "README.md",
  "assets",
  "hooks",
  "lib",
  "rules",
  "scripts",
  "sidecars",
  "skills"
];
const LEGACY_PRUNE_ENTRIES = ["mcp_config.json", "mcp"];

export function parseSemver(raw) {
  if (typeof raw !== "string") return null;
  const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/.exec(raw.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] || "",
    version: `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ""}`
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre && !pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre === pb.pre ? 0 : pa.pre > pb.pre ? 1 : -1;
}

export function readLocalPluginVersion(pluginRoot = DEFAULT_PLUGIN_ROOT) {
  for (const fname of ["plugin.json", "package.json"]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(pluginRoot, fname), "utf8").replace(/^\uFEFF/, ""));
      const v = parseSemver(parsed?.version)?.version;
      if (v) return v;
    } catch {}
  }
  return "0.0.0";
}

function getUpdateConfigPath() {
  return path.join(getStateRoot(), "update-state.json");
}

export function readUpdateConfig() {
  const defaults = {
    autoCheck: true,
    autoInstall: false,
    lastCheckAt: 0,
    latestVersion: "",
    latestSource: "",
    lastUpdatedAt: 0,
    lastUpdatedFrom: "",
    lastError: ""
  };
  try {
    const raw = fs.readFileSync(getUpdateConfigPath(), "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...defaults, ...parsed };
    }
  } catch {}
  return defaults;
}

export function writeUpdateConfig(patch = {}) {
  const cur = readUpdateConfig();
  const next = { ...cur, ...patch };
  const filePath = getUpdateConfigPath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
    try {
      fs.renameSync(tmp, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(next, null, 2), "utf8");
      try { fs.unlinkSync(tmp); } catch {}
    }
  } catch {}
  return next;
}

function readTarOctal(buf, start, len) {
  const str = buf.subarray(start, start + len).toString("utf8").replace(/\0.*$/, "").trim();
  if (!str) return 0;
  const val = parseInt(str, 8);
  return Number.isFinite(val) ? val : 0;
}

function readTarString(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return (zero >= 0 ? slice.subarray(0, zero) : slice).toString("utf8");
}

function parsePaxPath(buf) {
  const text = buf.toString("utf8");
  let idx = 0;
  while (idx < text.length) {
    const sp = text.indexOf(" ", idx);
    if (sp < 0) break;
    const recLen = parseInt(text.slice(idx, sp), 10);
    if (!Number.isFinite(recLen) || recLen <= 0) break;
    const rec = text.slice(sp + 1, idx + recLen);
    if (rec.startsWith("path=")) {
      return rec.slice(5).replace(/\n$/, "");
    }
    idx += recLen;
  }
  return "";
}

/**
 * Minimal, zero-dependency POSIX USTAR `.tar.gz` extractor.
 * Strips the GitHub archive top-level root folder and rejects path traversal / symlinks.
 * Returns Map<relativePosixPath, Buffer>.
 */
export function extractTarGzFiles(gzBuffer) {
  const tar = zlib.gunzipSync(gzBuffer);
  const files = new Map();
  let offset = 0;
  let paxNextPath = "";
  let gnuLongName = "";

  while (offset + 512 <= tar.length) {
    const hdr = tar.subarray(offset, offset + 512);
    offset += 512;

    // Two zero blocks signal end of archive
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (hdr[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const typeFlag = String.fromCharCode(hdr[156] || 48);
    const size = readTarOctal(hdr, 124, 12);
    const namePart = readTarString(hdr, 0, 100);
    const prefixPart = readTarString(hdr, 345, 155);
    let fullName = prefixPart ? `${prefixPart}/${namePart}` : namePart;

    const paddedSize = Math.ceil(size / 512) * 512;
    const payload = tar.subarray(offset, Math.min(offset + size, tar.length));
    offset += paddedSize;

    if (typeFlag === "x") {
      paxNextPath = parsePaxPath(payload) || paxNextPath;
      continue;
    }
    if (typeFlag === "L") {
      gnuLongName = payload.toString("utf8").replace(/\0.*$/, "");
      continue;
    }

    if (paxNextPath) {
      fullName = paxNextPath;
      paxNextPath = "";
    } else if (gnuLongName) {
      fullName = gnuLongName;
      gnuLongName = "";
    }

    // Only extract regular files ('0' or '\0')
    if (typeFlag !== "0" && typeFlag !== "\0") continue;

    const norm = fullName.replace(/\\/g, "/").replace(/^\/+/, "");
    const firstSlash = norm.indexOf("/");
    if (firstSlash < 0) continue;
    const rel = norm.slice(firstSlash + 1);
    if (!rel || rel.includes("..") || rel.startsWith("/") || path.isAbsolute(rel)) continue;

    files.set(rel, Buffer.from(payload));
  }
  return files;
}

function isRuntimeRelPath(rel) {
  const seg = rel.split("/")[0];
  return RUNTIME_ENTRIES.includes(seg);
}

function copyTree(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyTree(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

export function createPluginUpdateManager({
  pluginRoot = DEFAULT_PLUGIN_ROOT,
  fetchImpl = (...args) => fetch(...args),
  now = Date.now,
  onRestartRequired = null
} = {}) {
  let checkInFlight = null;
  let updateInFlight = null;

  function resolveInstallTarget() {
    // When running from an installed copy (no .git), update in place;
    // when running inside a git workspace checkout, update the user's installed global plugin directory.
    const isGitCheckout = fs.existsSync(path.join(pluginRoot, ".git"));
    if (!isGitCheckout) {
      return { targetDir: pluginRoot, isDevCheckout: false };
    }
    return {
      targetDir: path.join(os.homedir(), ".gemini", "config", "plugins", "task-tracker"),
      isDevCheckout: true
    };
  }

  async function fetchRemoteManifest() {
    let lastErr = "";
    // 1. Primary: raw.githubusercontent.com (fast, no GitHub API unauthenticated rate limits)
    try {
      const res = await fetchImpl(`${RAW_MANIFEST_URL}?t=${now()}`, {
        headers: { "User-Agent": "agy-task-tracker", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (res.ok) {
        const parsed = await res.json();
        const ver = parseSemver(parsed?.version)?.version;
        if (ver) {
          return { version: ver, source: "github-main", tarballUrl: MAIN_TARBALL_URL };
        }
      } else {
        lastErr = `raw HTTP ${res.status}`;
      }
    } catch (err) {
      lastErr = err?.message || String(err);
    }

    // 2. Fallback: GitHub Releases API
    try {
      const res = await fetchImpl(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "agy-task-tracker" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (res.ok) {
        const rel = await res.json();
        const ver = parseSemver(rel?.tag_name)?.version;
        if (ver) {
          return {
            version: ver,
            source: "github-release",
            tarballUrl: rel.tarball_url || `https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/tags/${rel.tag_name}`
          };
        }
      } else {
        lastErr = `release HTTP ${res.status}`;
      }
    } catch (err) {
      lastErr = err?.message || String(err);
    }

    throw new Error(lastErr || "Unable to reach GitHub");
  }

  function getStatusSnapshot() {
    const { targetDir, isDevCheckout } = resolveInstallTarget();
    const currentVersion = readLocalPluginVersion(targetDir) || readLocalPluginVersion(pluginRoot);
    const cfg = readUpdateConfig();
    const cmp = cfg.latestVersion ? compareSemver(cfg.latestVersion, currentVersion) : 0;
    return {
      ok: true,
      currentVersion,
      latestVersion: cfg.latestVersion || currentVersion,
      hasUpdate: cmp === 1,
      autoCheck: cfg.autoCheck !== false,
      autoInstall: Boolean(cfg.autoInstall),
      updating: Boolean(updateInFlight),
      lastCheckAt: cfg.lastCheckAt || 0,
      lastUpdatedAt: cfg.lastUpdatedAt || 0,
      lastUpdatedFrom: cfg.lastUpdatedFrom || "",
      lastError: cfg.lastError || "",
      repoUrl: REPO_URL,
      installTarget: targetDir,
      isDevCheckout
    };
  }

  async function checkForUpdate({ fresh = false, mode = "manual" } = {}) {
    const cfg = readUpdateConfig();
    if (!fresh && mode === "auto" && cfg.lastCheckAt > 0 && now() - cfg.lastCheckAt < CHECK_TTL_MS) {
      return getStatusSnapshot();
    }
    if (checkInFlight) return checkInFlight;

    checkInFlight = (async () => {
      try {
        const remote = await fetchRemoteManifest();
        writeUpdateConfig({
          lastCheckAt: now(),
          latestVersion: remote.version,
          latestSource: remote.source,
          lastError: ""
        });
        return getStatusSnapshot();
      } catch (err) {
        writeUpdateConfig({
          lastCheckAt: now(),
          lastError: err?.message || String(err)
        });
        return {
          ...getStatusSnapshot(),
          ok: false,
          error: err?.message || String(err)
        };
      } finally {
        checkInFlight = null;
      }
    })();

    return checkInFlight;
  }

  async function applyUpdate({ automatic = false } = {}) {
    if (updateInFlight) return updateInFlight;

    updateInFlight = (async () => {
      const { targetDir } = resolveInstallTarget();
      const previousVersion = readLocalPluginVersion(targetDir) || readLocalPluginVersion(pluginRoot);

      try {
        const remote = await fetchRemoteManifest();
        const cmp = compareSemver(remote.version, previousVersion);
        if (cmp !== 1) {
          writeUpdateConfig({
            lastCheckAt: now(),
            latestVersion: remote.version,
            lastError: ""
          });
          return {
            ok: true,
            updated: false,
            upToDate: true,
            currentVersion: previousVersion,
            latestVersion: remote.version
          };
        }

        const tarRes = await fetchImpl(remote.tarballUrl, {
          headers: { "User-Agent": "agy-task-tracker" },
          signal: AbortSignal.timeout(25000)
        });
        if (!tarRes.ok) {
          throw new Error(`Archive download failed: HTTP ${tarRes.status}`);
        }
        const gzBuf = Buffer.from(await tarRes.arrayBuffer());
        const extracted = extractTarGzFiles(gzBuf);

        for (const required of ["plugin.json", "hooks.json", "sidecars/monitor/sidecar.json", "hooks/progress-hook.mjs", "sidecars/monitor/server.mjs"]) {
          if (!extracted.has(required)) {
            throw new Error(`Downloaded package missing required file: ${required}`);
          }
        }

        const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-tt-upd-"));
        try {
          for (const [rel, buf] of extracted.entries()) {
            if (!isRuntimeRelPath(rel)) continue;
            const outPath = path.join(stageDir, rel);
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, buf);
          }

          // Re-apply Windows absolute node.exe pinning on staged sidecar.json
          if (process.platform === "win32" && process.execPath && fs.existsSync(process.execPath)) {
            const sidecarJsonPath = path.join(stageDir, "sidecars", "monitor", "sidecar.json");
            if (fs.existsSync(sidecarJsonPath)) {
              const sc = JSON.parse(fs.readFileSync(sidecarJsonPath, "utf8"));
              sc.command = process.execPath;
              fs.writeFileSync(sidecarJsonPath, JSON.stringify(sc, null, 2) + "\n", "utf8");
            }
          }

          fs.mkdirSync(targetDir, { recursive: true });
          for (const legacy of LEGACY_PRUNE_ENTRIES) {
            const p = path.join(targetDir, legacy);
            if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
          }

          for (const entry of RUNTIME_ENTRIES) {
            const srcEntry = path.join(stageDir, entry);
            const dstEntry = path.join(targetDir, entry);
            if (!fs.existsSync(srcEntry)) continue;
            copyTree(srcEntry, dstEntry);
          }
        } finally {
          fs.rmSync(stageDir, { recursive: true, force: true });
        }

        writeUpdateConfig({
          lastCheckAt: now(),
          latestVersion: remote.version,
          lastUpdatedAt: now(),
          lastUpdatedFrom: previousVersion,
          lastError: ""
        });

        const result = {
          ok: true,
          updated: true,
          automatic,
          previousVersion,
          version: remote.version,
          restarting: typeof onRestartRequired === "function"
        };

        if (typeof onRestartRequired === "function") {
          onRestartRequired(result);
        }
        return result;
      } catch (err) {
        const msg = err?.message || String(err);
        writeUpdateConfig({ lastError: msg });
        return {
          ok: false,
          updated: false,
          error: msg,
          currentVersion: previousVersion
        };
      } finally {
        updateInFlight = null;
      }
    })();

    return updateInFlight;
  }

  async function runStartupAutoUpdateCycle() {
    const cfg = readUpdateConfig();
    if (cfg.autoCheck === false) return { skipped: true };
    const status = await checkForUpdate({ mode: "auto" });
    if (status.ok && status.hasUpdate && cfg.autoInstall) {
      return applyUpdate({ automatic: true });
    }
    return status;
  }

  function updateSettings({ autoCheck, autoInstall } = {}) {
    const patch = {};
    if (typeof autoCheck === "boolean") patch.autoCheck = autoCheck;
    if (typeof autoInstall === "boolean") patch.autoInstall = autoInstall;
    writeUpdateConfig(patch);
    return getStatusSnapshot();
  }

  return {
    getStatusSnapshot,
    checkForUpdate,
    applyUpdate,
    runStartupAutoUpdateCycle,
    updateSettings
  };
}
