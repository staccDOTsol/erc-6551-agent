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
import { afterEach, describe, expect, it } from "vitest";

/** Mirrors production createMcpExpressApp options in src/index.ts */
const PROD_ALLOWED_HOSTS = [
  "127.0.0.1",
  "localhost",
  "agent.hoodstreet.capital",
] as const;

function createProbeApp() {
  const app = createMcpExpressApp({
    host: "127.0.0.1",
    allowedHosts: [...PROD_ALLOWED_HOSTS],
  });
  app.get("/probe", (_req, res) => {
    res.status(200).json({ ok: true });
  });
  return app;
}

function listen(app: ReturnType<typeof createProbeApp>): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1");
    server.once("listening", () => resolve(server));
    server.once("error", reject);
  });
}

function request(port: number, hostHeader: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/probe",
        method: "GET",
        headers: { Host: hostHeader },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("MCP allowedHosts (HoodStreet public hostname)", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
          }),
      ),
    );
  });

  async function probe(hostHeader: string) {
    const server = await listen(createProbeApp());
    servers.push(server);
    const { port } = server.address() as AddressInfo;
    return request(port, hostHeader);
  }

  it("accepts Host 127.0.0.1", async () => {
    const res = await probe("127.0.0.1");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
  });

  it("accepts Host localhost", async () => {
    const res = await probe("localhost");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
  });

  it("accepts Host agent.hoodstreet.capital", async () => {
    const res = await probe("agent.hoodstreet.capital");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
  });

  it("accepts Host agent.hoodstreet.capital with a port (hostname-only match)", async () => {
    const res = await probe("agent.hoodstreet.capital:443");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
  });

  it("rejects an unrelated Host", async () => {
    const res = await probe("evil.example");
    expect(res.status).toBe(403);
    expect(res.body).toMatch(/Invalid Host/i);
  });

  it("rejects agent.ccff00.club (not an allowed public hostname)", async () => {
    const res = await probe("agent.ccff00.club");
    expect(res.status).toBe(403);
    expect(res.body).toMatch(/Invalid Host/i);
  });
});
