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

import express from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createApplication } from "./app.js";
import { createMcpServer } from "./mcp/server.js";
import { log } from "./lib/log.js";
import { assertHttpSecurityConfig, httpSecurity } from "./security/http.js";
import { registerCcff00MintHttp } from "./http/ccff00-mint.js";
import { mcpQuoteRateLimit } from "./security/rate-limit.js";

const application = await createApplication();
assertHttpSecurityConfig(application.config);
const app = createMcpExpressApp({
  host: "127.0.0.1",
  allowedHosts: [
    "127.0.0.1",
    "localhost",
    "agent.hoodstreet.capital",
  ],
});
app.use("/mcp", httpSecurity(application.config));
app.use(express.json({ limit: "256kb" }));
app.use("/mcp", mcpQuoteRateLimit());
if (application.mints) registerCcff00MintHttp(app, application.mints, application.config.webOrigins, application.config.browserMintApiEnabled);
app.get("/health", (_req, res) => res.json({ ok: true, service: "erc-6551-agent", adapter: application.adapter.id, mode: application.config.mode, chainId: 4663 }));
app.post("/mcp", async (req, res) => {
  const server = createMcpServer(application);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { void transport.close(); void server.close(); });
  try { await server.connect(transport); await transport.handleRequest(req, res, req.body); }
  catch (error) { log("mcp_request_failed", { error: error instanceof Error ? error.message : "unknown" }); if (!res.headersSent) res.status(500).json({ error: "MCP request failed" }); }
});
app.get("/mcp", (_req, res) => res.status(405).json({ error: "Use POST /mcp" }));
app.delete("/mcp", (_req, res) => res.status(405).json({ error: "Stateless session deletion is not required" }));
app.listen(application.config.port, "127.0.0.1", () => log("server_started", { port: application.config.port, adapter: application.adapter.id, mode: application.config.mode, chainId: 4663 }));
