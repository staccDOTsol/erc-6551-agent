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

import type { Express, RequestHandler } from "express";
import { getAddress, isHash, type Hash } from "viem";
import type { Ccff00MintCapability } from "../capabilities/ccff00/mint.js";
import { trustedClientIdentity } from "../security/rate-limit.js";

function websiteOrigin(allowedOrigins: Set<string>): RequestHandler {
  return (request, response, next) => {
    const origin = request.get("origin");
    if (!origin || !allowedOrigins.has(origin)) {
      response.status(403).json({ error: "Origin is not allowed." });
      return;
    }
    response.set("Access-Control-Allow-Origin", origin);
    response.set("Vary", "Origin");
    next();
  };
}

export function capabilityClientIdentity(remoteAddress: string | undefined, forwardedAddress: string | undefined): string {
  return trustedClientIdentity(remoteAddress, forwardedAddress);
}

export function capabilityRateLimit(maxRequests = 30, windowMs = 60_000, maxBuckets = 2_048, globalMaxRequests = 300): RequestHandler {
  const buckets = new Map<string, { startedAt: number; count: number }>();
  let global = { startedAt: Date.now(), count: 0 };
  return (request, response, next) => {
    const key = capabilityClientIdentity(request.socket.remoteAddress, request.get("cf-connecting-ip"));
    const now = Date.now();

    const current = buckets.get(key);
    const bucket = !current || now - current.startedAt >= windowMs ? { startedAt: now, count: 0 } : current;
    bucket.count += 1;
    if (!current && buckets.size >= maxBuckets) {
      const oldest = buckets.keys().next().value as string | undefined;
      if (oldest !== undefined) buckets.delete(oldest);
    }
    buckets.delete(key);
    buckets.set(key, bucket);
    if (bucket.count > maxRequests) {
      response.status(429).json({ error: "Mint capability rate limit exceeded." });
      return;
    }
    if (now - global.startedAt >= windowMs) global = { startedAt: now, count: 0 };
    global.count += 1;
    if (global.count > globalMaxRequests) {
      response.status(429).json({ error: "Mint capability rate limit exceeded." });
      return;
    }
    next();
  };
}

const route = "/api/capabilities/ccff00/mint";
function operationAccessToken(body: unknown): string {
  const token = String((body as { operationAccessToken?: unknown } | undefined)?.operationAccessToken ?? "");
  if (token.length < 32 || token.length > 200) throw new Error("Valid operation access token is required.");
  return token;
}

export function registerCcff00MintHttp(app: Express, mints: Ccff00MintCapability, allowedOrigins: Set<string>, enabled = false): void {
  if (!enabled) return;
  const origin = websiteOrigin(allowedOrigins);
  const rateLimit = capabilityRateLimit();
  const guarded = (handler: (request: any) => Promise<unknown>) => async (request: any, response: any) => {
    try { response.json(await handler(request)); }
    catch (error) { response.status(400).json({ error: error instanceof Error ? error.message : "Mint capability request failed." }); }
  };

  const preflight = [
    `${route}/prepare`,
    `${route}/:operationId/simulate`,
    `${route}/:operationId/confirm`,
  ];
  for (const path of preflight) app.options(path, origin, (_request, response) => response.set("Access-Control-Allow-Methods", "POST, OPTIONS").set("Access-Control-Allow-Headers", "Content-Type").status(204).end());

  app.post(`${route}/prepare`, origin, rateLimit, guarded(async (request) => {
    const parentWallet = getAddress(String(request.body?.parentWallet ?? ""));
    const raw = String(request.body?.quantity ?? "");
    if (!/^[1-9]\d*$/.test(raw)) throw new Error("Quantity must be a positive digits-only string.");
    return mints.prepare({ parentWallet, quantity: BigInt(raw), submissionMode: "external-signature" });
  }));

  app.post(`${route}/:operationId/simulate`, origin, rateLimit, guarded(async (request) => mints.simulate(String(request.params.operationId), operationAccessToken(request.body))));

  app.post(`${route}/:operationId/confirm`, origin, rateLimit, guarded(async (request) => {
    const transactionHash = String(request.body?.transactionHash ?? "");
    if (!isHash(transactionHash)) throw new Error("Valid transaction hash is required.");
    return mints.confirmExternal({ operationId: String(request.params.operationId), transactionHash: transactionHash as Hash, operationAccessToken: operationAccessToken(request.body) });
  }));
}
