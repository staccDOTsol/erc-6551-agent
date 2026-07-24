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

import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/env.js";
import { assertHttpSecurityConfig, httpSecurity } from "../src/security/http.js";

function invoke(headers: Record<string, string>, token?: string) {
  const config = loadConfig({
    STONK_MODE: "write",
    STONK_OWNER_PRIVATE_KEY: `0x${"11".repeat(32)}`,
    MCP_HTTP_AUTH_TOKEN: token,
  });
  const request = { get: (name: string) => headers[name.toLowerCase()] } as any;
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this; },
    set() { return this; },
    json(body: unknown) { this.body = body; return this; },
  } as any;
  const next = vi.fn();
  httpSecurity(config)(request, response, next);
  return { response, next };
}

describe("HTTP MCP security", () => {
  it("refuses to start write-mode HTTP without a bearer token", () => {
    const config = loadConfig({ STONK_MODE: "write", STONK_OWNER_PRIVATE_KEY: `0x${"11".repeat(32)}` });
    expect(() => assertHttpSecurityConfig(config)).toThrow(/HTTP_AUTH_TOKEN|bearer token/i);
  });

  it("rejects browser-origin requests in write mode", () => {
    const { response, next } = invoke({ origin: "https://evil.example", authorization: `Bearer ${"a".repeat(32)}` }, "a".repeat(32));
    expect(response.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("requires the configured bearer token", () => {
    const { response, next } = invoke({}, "a".repeat(32));
    expect(response.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows a non-browser request carrying the correct bearer token", () => {
    const { next } = invoke({ authorization: `Bearer ${"a".repeat(32)}` }, "a".repeat(32));
    expect(next).toHaveBeenCalledOnce();
  });
});
