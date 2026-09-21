/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 *
 * Built by hempmillionaire for HoodStreet
 * https://hoodstreet.capital
 *
 * Official HoodStreet MCP:
 * https://agent.hoodstreet.capital/mcp
 *
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { isIP } from "node:net";
import type { RequestHandler } from "express";

const QUOTE_TOOLS = new Set(["get_neon_trade_quote", "get_trade_quote", "prepare_wallet_action", "discover_wallet_tokens", "discover_wallet_nfts", "prepare_nft_mint", "prepare_marketplace_fulfillment", "prepare_marketplace_order_signature", "prepare_marketplace_cancellation", "prepare_marketplace_approval"]);
const isLoopback = (address: string) => address === "::1" || address.startsWith("127.") || address.startsWith("::ffff:127.");

export function trustedClientIdentity(remoteAddress: string | undefined, forwardedAddress: string | undefined): string {
  const remote = remoteAddress || "unknown";
  const forwarded = forwardedAddress?.trim();
  return isLoopback(remote) && forwarded !== undefined && isIP(forwarded) !== 0 ? forwarded : remote;
}

export class ShortLivedDeduper<T> {
  private readonly entries = new Map<string, { expiresAt: number; value: Promise<T> }>();
  constructor(private readonly maxEntries = 128, private readonly ttlMs = 3_000) {}

  getOrCreate(key: string, factory: () => Promise<T>, now = Date.now()): Promise<T> {
    const existing = this.entries.get(key);
    if (existing && existing.expiresAt > now) return existing.value;
    if (existing) this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    const value = factory();
    this.entries.set(key, { expiresAt: now + this.ttlMs, value });
    void value.catch(() => { if (this.entries.get(key)?.value === value) this.entries.delete(key); });
    return value;
  }
}

function quoteCallCount(body: unknown): number {
  const requests = Array.isArray(body) ? body : [body];
  return requests.reduce((count, candidate) => {
    if (!candidate || typeof candidate !== "object") return count;
    const request = candidate as { method?: unknown; params?: { name?: unknown } };
    return count + (request.method === "tools/call" && typeof request.params?.name === "string" && QUOTE_TOOLS.has(request.params.name) ? 1 : 0);
  }, 0);
}

export function mcpQuoteRateLimit(options: { perClient?: number; global?: number; windowMs?: number; maxBuckets?: number } = {}): RequestHandler {
  const perClient = options.perClient ?? 20;
  const globalLimit = options.global ?? 200;
  const windowMs = options.windowMs ?? 60_000;
  const maxBuckets = options.maxBuckets ?? 2_048;
  const buckets = new Map<string, { startedAt: number; count: number }>();
  let global = { startedAt: Date.now(), count: 0 };
  return (request, response, next) => {
    const quoteCalls = quoteCallCount(request.body);
    if (quoteCalls === 0) { next(); return; }
    const now = Date.now();
    const key = trustedClientIdentity(request.socket.remoteAddress, request.get("cf-connecting-ip"));
    const current = buckets.get(key);
    const bucket = !current || now - current.startedAt >= windowMs ? { startedAt: now, count: 0 } : current;
    bucket.count += quoteCalls;
    if (!current && buckets.size >= maxBuckets) {
      const oldest = buckets.keys().next().value as string | undefined;
      if (oldest !== undefined) buckets.delete(oldest);
    }
    buckets.delete(key);
    buckets.set(key, bucket);
    if (bucket.count > perClient) { response.status(429).json({ error: "MCP public operation rate limit exceeded." }); return; }
    if (now - global.startedAt >= windowMs) global = { startedAt: now, count: 0 };
    global.count += quoteCalls;
    if (global.count > globalLimit) { response.status(429).json({ error: "MCP public operation rate limit exceeded." }); return; }
    next();
  };
}
