import http from "node:http";
import type { AddressInfo } from "node:net";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerCcff00MintHttp } from "../../src/http/ccff00-mint.js";

const servers: http.Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))); });

async function appWith(mints: any) {
  const app = createMcpExpressApp({ host: "127.0.0.1", allowedHosts: ["127.0.0.1"] });
  app.use(express.json());
  registerCcff00MintHttp(app, mints, new Set(["https://hoodstreet.capital"]));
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
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString()), origin: response.headers["access-control-allow-origin"] }));
    });
    request.on("error", reject); request.end(payload);
  });
}

describe("CCFF00 mint website HTTP adapter", () => {
  it("allows the configured website origin and delegates prepare without server signing", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    const response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "2" });
    expect(response).toEqual({ status: 200, body: { operationId: "op" }, origin: "https://hoodstreet.capital" });
    expect(mints.prepare).toHaveBeenCalledWith({ parentWallet: "0x2222222222222222222222222222222222222222", quantity: 2n, submissionMode: "external-signature" });
  });

  it("rate limits spoofable public-origin traffic before unbounded operation creation", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    let response;
    for (let index = 0; index < 31; index += 1) response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" });
    expect(response?.status).toBe(429);
    expect(mints.prepare).toHaveBeenCalledTimes(30);
  });

  it("cannot bypass the global capability limit by rotating forwarded client identities", async () => {
    const mints = { prepare: vi.fn().mockResolvedValue({ operationId: "op" }), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    let response;
    for (let index = 0; index < 31; index += 1) {
      response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://hoodstreet.capital", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" }, { "cf-connecting-ip": `198.51.100.${index + 1}` });
    }
    expect(response?.status).toBe(429);
    expect(mints.prepare).toHaveBeenCalledTimes(30);
  });

  it("rejects an unknown browser origin before invoking the capability", async () => {
    const mints = { prepare: vi.fn(), simulate: vi.fn(), confirmExternal: vi.fn() };
    const port = await appWith(mints);
    const response = await post(port, "/api/capabilities/ccff00/mint/prepare", "https://evil.example", { parentWallet: "0x2222222222222222222222222222222222222222", quantity: "1" });
    expect(response.status).toBe(403);
    expect(mints.prepare).not.toHaveBeenCalled();
  });
});
