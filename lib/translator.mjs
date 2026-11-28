import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getStateRoot } from "./state-store.mjs";

const MAX_CACHE_ENTRIES = 600;
const MAX_TEXT_CHARS = 3000;
const REQUEST_TIMEOUT_MS = 6000;

let memCache = null; // Map<key, { text, provider, at }>
const inFlight = new Map(); // key -> Promise

function getCacheFilePath() {
  return path.join(getStateRoot(), "translation-cache.json");
}

function loadCache() {
  if (memCache) return memCache;
  memCache = new Map();
  try {
    const raw = fs.readFileSync(getCacheFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.text === "string") {
          memCache.set(k, v);
        }
      }
    }
  } catch {}
  return memCache;
}

function saveCache() {
  if (!memCache) return;
  try {
    while (memCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = memCache.keys().next().value;
      memCache.delete(oldestKey);
    }
    const filePath = getCacheFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const obj = Object.fromEntries(memCache.entries());
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj), "utf8");
    try {
      fs.renameSync(tmp, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(obj), "utf8");
      try { fs.unlinkSync(tmp); } catch {}
    }
  } catch {}
}

export function detectTextLang(text) {
  const s = String(text || "");
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (cjk >= 4 && cjk * 3 >= latin) return "zh";
  if (latin >= 4 && cjk === 0) return "en";
  if (cjk > latin) return "zh";
  return latin > 0 ? "en" : "other";
}

function makeCacheKey(targetLang, text) {
  const hash = crypto.createHash("sha256").update(text).digest("hex").slice(0, 24);
  return `${targetLang}:${hash}`;
}

async function translateViaGoogleGtx(text, targetLang) {
  const tl = targetLang === "zh" ? "zh-CN" : "en";
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`google-gtx HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json) || !Array.isArray(json[0])) {
    throw new Error("google-gtx unexpected payload");
  }
  const joined = json[0]
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
    .join("")
    .trim();
  if (!joined) throw new Error("google-gtx empty result");
  return { text: joined, provider: "google" };
}

async function translateViaGoogleClients5(text, targetLang) {
  const tl = targetLang === "zh" ? "zh-CN" : "en";
  const url =
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`google-c5 HTTP ${res.status}`);
  const json = await res.json();
  let joined = "";
  if (Array.isArray(json)) {
    if (typeof json[0] === "string") {
      joined = json[0];
    } else if (Array.isArray(json[0]) && typeof json[0][0] === "string") {
      joined = json[0][0];
    }
  }
  joined = String(joined || "").trim();
  if (!joined) throw new Error("google-c5 empty result");
  return { text: joined, provider: "google-c5" };
}

async function translateViaMyMemory(text, targetLang) {
  const langpair = targetLang === "zh" ? "en|zh-CN" : "zh-CN|en";
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=${encodeURIComponent(langpair)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`mymemory HTTP ${res.status}`);
  const json = await res.json();
  const translated = String(json?.responseData?.translatedText || "").trim();
  if (!translated || /MYMEMORY WARNING/i.test(translated)) {
    throw new Error("mymemory quota/empty");
  }
  return { text: translated, provider: "mymemory" };
}

export async function translateText(rawText, targetLang = "zh", { customTranslator = null } = {}) {
  const text = String(rawText || "").trim().slice(0, MAX_TEXT_CHARS);
  const lang = targetLang === "en" ? "en" : "zh";
  if (!text) {
    return { ok: true, text: "", translated: false, cached: false, provider: "noop" };
  }

  const detected = detectTextLang(text);
  if (detected === lang || detected === "other") {
    return { ok: true, text, translated: false, cached: false, provider: "same-lang" };
  }

  const cache = loadCache();
  const key = makeCacheKey(lang, text);
  const hit = cache.get(key);
  if (hit && hit.text) {
    // Refresh LRU position
    cache.delete(key);
    cache.set(key, hit);
    return { ok: true, text: hit.text, translated: true, cached: true, provider: hit.provider || "cache" };
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const job = (async () => {
    const providers = customTranslator
      ? [() => customTranslator(text, lang)]
      : [
          () => translateViaGoogleGtx(text, lang),
          () => translateViaGoogleClients5(text, lang),
          () => translateViaMyMemory(text, lang)
        ];

    let lastErr = "";
    for (const run of providers) {
      try {
        const out = await run();
        if (out && typeof out.text === "string" && out.text.trim()) {
          const finalText = out.text.trim();
          cache.set(key, { text: finalText, provider: out.provider || "custom", at: Date.now() });
          saveCache();
          return { ok: true, text: finalText, translated: true, cached: false, provider: out.provider || "custom" };
        }
      } catch (err) {
        lastErr = err?.message || String(err);
      }
    }
    return { ok: false, text, translated: false, cached: false, error: lastErr || "translation unavailable" };
  })();

  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}

export async function translateBatch(items = [], targetLang = "zh", options = {}) {
  const safeItems = Array.isArray(items) ? items.slice(0, 12) : [];
  const results = {};
  await Promise.all(
    safeItems.map(async (item) => {
      if (!item || typeof item.id !== "string" || !item.id.trim()) return;
      const res = await translateText(item.text || "", targetLang, options);
      results[item.id] = res;
    })
  );
  return { targetLang: targetLang === "en" ? "en" : "zh", results };
}
