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

import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { mcpQuoteRateLimit, ShortLivedDeduper } from "../src/security/rate-limit.js";

const servers: http.Server[] = [];
afterEach(async () => Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))));

async function server() {
  const app = express();
  app.use(express.json());
  app.post("/mcp", mcpQuoteRateLimit({ perClient: 2, global: 5, windowMs: 60_000, maxBuckets: 4 }), (_request, response) => response.json({ ok: true }));
  const instance = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => instance.once("listening", resolve));
  servers.push(instance);
  return (instance.address() as AddressInfo).port;
}

function call(port: number, tool: string, ip = "198.51.100.1") {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: {} } });
  return new Promise<number>((resolve, reject) => {
    const request = http.request({ hostname: "127.0.0.1", port, path: "/mcp", method: "POST", headers: { Host: "127.0.0.1", "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "cf-connecting-ip": ip } }, (response) => {
      response.resume(); response.on("end", () => resolve(response.statusCode ?? 0));
    });
    request.on("error", reject); request.end(body);
  });
}

function callBatch(port: number, tools: string[], ip = "198.51.100.1") {
  const body = JSON.stringify(tools.map((name, index) => ({ jsonrpc: "2.0", id: index + 1, method: "tools/call", params: { name, arguments: {} } })));
  return new Promise<number>((resolve, reject) => {
    const request = http.request({ hostname: "127.0.0.1", port, path: "/mcp", method: "POST", headers: { Host: "127.0.0.1", "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "cf-connecting-ip": ip } }, (response) => {
      response.resume(); response.on("end", () => resolve(response.statusCode ?? 0));
    });
    request.on("error", reject); request.end(body);
  });
}

describe("public MCP quote rate protection", () => {
  it("deduplicates identical in-flight or short-lived upstream work without sharing caller operations", async () => {
    const deduper = new ShortLivedDeduper<string>(2, 1_000);
    let calls = 0;
    const factory = async () => { calls += 1; return `quote-${calls}`; };
    await expect(deduper.getOrCreate("same", factory)).resolves.toBe("quote-1");
    await expect(deduper.getOrCreate("same", factory)).resolves.toBe("quote-1");
    await deduper.getOrCreate("other", factory);
    await deduper.getOrCreate("third", factory);
    await expect(deduper.getOrCreate("same", factory)).resolves.toBe("quote-4");
  });

  it("limits quote tools per trusted client without throttling harmless reads", async () => {
    const port = await server();
    expect(await call(port, "get_neon_trade_quote")).toBe(200);
    expect(await call(port, "get_neon_trade_quote")).toBe(200);
    expect(await call(port, "get_neon_trade_quote")).toBe(429);
    for (let index = 0; index < 5; index += 1) expect(await call(port, "get_neon_wallet")).toBe(200);
  });

  it("counts every quote call inside a JSON-RPC batch", async () => {
    const port = await server();
    expect(await callBatch(port, ["get_neon_trade_quote", "get_neon_wallet", "get_neon_trade_quote"])).toBe(200);
    expect(await callBatch(port, ["get_neon_trade_quote", "get_neon_trade_quote", "get_neon_trade_quote"])).toBe(429);
  });

  it("also limits new public wallet preparation and discovery work", async () => {
    const port = await server();
    expect(await call(port, "prepare_wallet_action")).toBe(200);
    expect(await call(port, "discover_wallet_tokens")).toBe(200);
    expect(await call(port, "discover_wallet_nfts")).toBe(429);
  });

  it("keeps a separate global quote ceiling across client rotation", async () => {
    const port = await server();
    for (let index = 1; index <= 5; index += 1) expect(await call(port, "get_trade_quote", `198.51.100.${index}`)).toBe(200);
    expect(await call(port, "get_trade_quote", "198.51.100.99")).toBe(429);
  });
});
