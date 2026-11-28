#!/usr/bin/env node
/**
 * Install or update the task-tracker plugin into the local Antigravity global plugins directory:
 *   ~/.gemini/config/plugins/task-tracker
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_ROOT = path.resolve(__dirname, "..");
const DEST_ROOT = path.join(os.homedir(), ".gemini", "config", "plugins", "task-tracker");

const INCLUDE_ENTRIES = [
  "plugin.json",
  "hooks.json",
  "README.md",
  "assets",
  "hooks",
  "lib",
  "rules",
  "scripts/step-stats.mjs",
  "sidecars",
  "skills"
];

// Clean up legacy v1.x inline-card MCP files if upgrading from an older version
const LEGACY_PRUNE_ENTRIES = ["mcp_config.json", "mcp"];

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

fs.mkdirSync(DEST_ROOT, { recursive: true });

for (const legacy of LEGACY_PRUNE_ENTRIES) {
  const target = path.join(DEST_ROOT, legacy);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`Removed legacy v1 entry: ${legacy}`);
  }
}

for (const rel of INCLUDE_ENTRIES) {
  const srcPath = path.join(SRC_ROOT, rel);
  const dstPath = path.join(DEST_ROOT, rel);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing expected plugin file or directory: ${srcPath}`);
  }
  copyRecursive(srcPath, dstPath);
}

// On Windows, pin sidecar.json command to the absolute node.exe path (process.execPath)
// to avoid Antigravity's built-in node.cmd shim failing under non-ASCII user profile paths.
if (process.platform === "win32" && process.execPath && fs.existsSync(process.execPath)) {
  const installedSidecarJson = path.join(DEST_ROOT, "sidecars", "monitor", "sidecar.json");
  if (fs.existsSync(installedSidecarJson)) {
    const cfg = JSON.parse(fs.readFileSync(installedSidecarJson, "utf8"));
    cfg.command = process.execPath;
    fs.writeFileSync(installedSidecarJson, JSON.stringify(cfg, null, 2) + "\n", "utf8");
    console.log(`Pinned sidecar command to: ${process.execPath}`);
  }
}

console.log(`Installed task-tracker plugin to: ${DEST_ROOT}`);
