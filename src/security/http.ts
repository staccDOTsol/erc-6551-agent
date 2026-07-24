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

import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import type { AgentConfig } from "../env.js";

function equalSecret(actual: string, expected: string): boolean {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function assertHttpSecurityConfig(config: AgentConfig): void {
  if (config.mode === "write" && !config.httpAuthToken) {
    throw new Error("MCP_HTTP_AUTH_TOKEN is required to start the HTTP transport in write mode. Use stdio when HTTP access is not needed.");
  }
}

export function httpSecurity(config: AgentConfig): RequestHandler {
  return (request, response, next) => {
    const origin = request.get("origin");
    if (config.mode === "write" && origin) {
      response.status(403).json({ error: "Browser-origin requests are disabled in write mode." });
      return;
    }
    if (origin) {
      let parsed: URL;
      try { parsed = new URL(origin); }
      catch { response.status(403).json({ error: "Invalid Origin header." }); return; }
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
        response.status(403).json({ error: "Origin is not allowed." });
        return;
      }
    }
    if (config.httpAuthToken) {
      const header = request.get("authorization") ?? "";
      const actual = header.startsWith("Bearer ") ? header.slice(7) : "";
      if (!equalSecret(actual, config.httpAuthToken)) {
        response.status(401).set("WWW-Authenticate", "Bearer").json({ error: "Unauthorized." });
        return;
      }
    }
    next();
  };
}
