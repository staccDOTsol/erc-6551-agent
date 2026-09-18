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
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capabilityClientIdentity, capabilityRateLimit, registerCcff00MintHttp } from "../../src/http/ccff00-mint.js";

const servers: http.Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))); });

async function appWith(mints: any, browserMintApiEnabled = true) {
  const app = createMcpExpressApp({ host: "127.0.0.1", allowedHosts: ["127.0.0.1"] });
  app.use(express.json());
  registerCcff00MintHttp(app, mints, new Set(["https://hoodstreet.capital"]), browserMintApiEnabled);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

function post(port: number, path: string, origin: string, body: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: any; origin?: string }>((resolve, reject) => {
    const payload = JSON.stringify(body);
    const request = http.request({ hostname: "127.0.0.1", port, path, method: "POST", headers: { Host: "127.0.0.1", Origin: origin, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), ...headers } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString();
        let body: unknown = text;
        try { body = JSON.parse(text); } catch { /* Non-JSON 404/empty responses are valid test results. */ }
        resolve({ status: response.statusCode ?? 0, body, origin: response.headers["access-control-allow-origin"] });
      });
    });
    request.on("error", reject); request.end(payload);
  });
}

describe("CCFF00 mint website HTTP adapter", () => {
  it("does not register browser mint routes unless explicitly enabled", async () => {
    const mints = { prepare: vi.fn(), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints, false);
    const response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x1111111111111111111111111111111111111111", quantity: "1" });
    expect(response.status).toBe(404);
    expect(mints.prepare).not.toHaveBeenCalled();
  });

  it("allows the configured website origin and delegates prepare without server signing", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    const response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "2" });
    expect(response).toEqual({ status: 200, body: { operationId: "op" }, origin: "https://hoodstreet.capital" });
    expect(mints.prepare).toHaveBeenCalledWith({ parentWallet: "0x2222222222222222222222222222222222222222", quantity: 2n, submissionMode: "external-signature" });
  });

  it("requires and delegates the operation access token for private lifecycle routes", async () => {
    const mints = { prepare: vi.fn(), simulate: vi.fn().mockResolvedValue({ status: "simulated" }), confirmExternal: vi.fn().mockResolvedValue({ status: "verified" }) };
    const port = await appWith(mints);
    const operationId = "11111111-1111-4111-8111-111111111111";
    const operationAccessToken = "operation-access-token-with-at-least-32-characters";
    expect((await post(port, `/api/capabilities/ccff00/mint/${operationId}/simulate`, "https://hoodstreet.capital", { operationAccessToken })).status).toBe(200);
    expect((await post(port, `/api/capabilities/ccff00/mint/${operationId}/confirm`, "https://hoodstreet.capital", { operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).status).toBe(200);
    expect(mints.simulate).toHaveBeenCalledWith(operationId, operationAccessToken);
    expect(mints.confirmExternal).toHaveBeenCalledWith({ operationId, operationAccessToken, transactionHash: `0x${"11".repeat(32)}` });
  });

  it("rate limits spoofable public-origin traffic before unbounded operation creation", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    let response;
    for (let index = 0; index < 31; index += 1) response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" });
    expect(response?.status).toBe(429);
    expect(mints.prepare).toHaveBeenCalledTimes(30);
  });

  it("does not let one throttled client consume the global safety budget", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    for (let index = 0; index < 301; index += 1) {
      await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" });
    }
    const freshClient = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" }, { "cf-connecting-ip": "198.51.100.99" });
    expect(freshClient.status).toBe(200);
    expect(mints.prepare).toHaveBeenCalledTimes(31);
  });

  it("keeps client identity state bounded by evicting the oldest bucket", async () => {
    const app = express();
    app.use(express.json());
    app.post("/limited", capabilityRateLimit(30, 60_000, 3, 1_000), (_request, response) => response.status(200).json({ ok: true }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    for (let index = 1; index <= 4; index += 1) {
      expect((await post(port, "/limited", "https://hoodstreet.capital", {}, { "cf-connecting-ip": `198.51.100.${index}` })).status).toBe(200);
    }
    for (let requestNumber = 1; requestNumber <= 30; requestNumber += 1) {
      expect((await post(port, "/limited", "https://hoodstreet.capital", {}, { "cf-connecting-ip": "198.51.100.1" })).status).toBe(200);
    }
    expect((await post(port, "/limited", "https://hoodstreet.capital", {}, { "cf-connecting-ip": "198.51.100.1" })).status).toBe(429);
  });

  it("uses forwarded identity only across the loopback proxy boundary", () => {
    expect(capabilityClientIdentity("203.0.113.9", "198.51.100.4")).toBe("203.0.113.9");
    expect(capabilityClientIdentity("127.0.0.1", "198.51.100.4")).toBe("198.51.100.4");
    expect(capabilityClientIdentity("::ffff:127.0.0.1", "not-an-ip")).toBe("::ffff:127.0.0.1");
  });

  it("keeps the global safety ceiling separate from the per-client limit", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    let response;
    for (let index = 0; index < 31; index += 1) {
      response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" }, { "cf-connecting-ip": `198.51.100.${index + 1}` });
    }
    expect(response?.status).toBe(200);
    expect(mints.prepare).toHaveBeenCalledTimes(31);
  });

  it("enforces the higher global safety ceiling under identity rotation", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    let response;
    for (let index = 0; index < 301; index += 1) {
      const third = Math.floor(index / 250);
      const fourth = (index % 250) + 1;
      response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" }, { "cf-connecting-ip": `198.51.${third}.${fourth}` });
    }
    expect(response?.status).toBe(429);
    expect(mints.prepare).toHaveBeenCalledTimes(300);
  });

  it("rejects an unknown browser origin before invoking the capability", async () => {
    const mints = { prepare: vi.fn(), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    const response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://evil.example", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" });
    expect(response.status).toBe(403);
    expect(mints.prepare).not.toHaveBeenCalled();
  });
});
