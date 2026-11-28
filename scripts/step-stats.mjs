#!/usr/bin/env node
/**
 * Print concise real-time per-step token & duration telemetry for the current conversation.
 * Used by agents or users to inspect 100% factual token usage & timing without guessing.
 */
import { getProgressPayload } from "../lib/progress-aggregator.mjs";

const convId = process.argv[2] || process.env.ANTIGRAVITY_CONVERSATION_ID || "";
const payload = getProgressPayload(convId, "", Date.now());
const snap = payload.snapshot;

function fmtK(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(v);
}

function fmtMs(ms) {
  const v = Math.max(0, Number(ms || 0));
  if (v < 1000) return `${Math.round(v)}ms`;
  return `${(v / 1000).toFixed(1)}s`;
}

const steps = (snap.thinkingEntries || []).map((e, idx) => ({
  step: idx + 1,
  duration: fmtMs(e.durationMs),
  inputTokens: fmtK(e.tokens?.input),
  cacheTokens: fmtK(e.tokens?.cacheRead),
  outputTokens: fmtK(e.tokens?.output),
  actions: (e.nextActions || []).map((a) => a.zh).slice(0, 3)
}));

console.log(
  JSON.stringify(
    {
      conversationId: snap.conversationId,
      turnElapsed: snap.turnStartedAt ? fmtMs(Date.now() - snap.turnStartedAt) : "0s",
      turnTokens: {
        newInput: fmtK(snap.metrics.turnInputTokens),
        cacheRead: fmtK(snap.metrics.turnCacheReadTokens),
        output: fmtK(snap.metrics.turnOutputTokens),
        contextWindow: fmtK(snap.metrics.inputTokens)
      },
      steps
    },
    null,
    2
  )
);
