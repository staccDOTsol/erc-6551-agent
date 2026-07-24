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

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";

const names = ["get_broker_wallet", "get_broker_assets", "get_stock_balances", "get_trade_quote", "simulate_trade", "execute_trade", "get_trade_status", "post_trade_to_x"];

describe("public MCP surface", () => {
  it("registers exactly the eight bounty tools", async () => {
    const context = { adapter: {} as any, trades: {} as any };
    const server = createMcpServer(context);
    const client = new Client({ name: "test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.listTools();
    expect(result.tools.map((tool) => tool.name).sort()).toEqual([...names].sort());
    await client.close(); await server.close();
  });

  it("returns a tool error rather than executing when the trade service rejects read-only mode", async () => {
    const context = { adapter: {} as any, trades: { execute: vi.fn().mockRejectedValue(new Error("read-only mode")) } as any };
    const server = createMcpServer(context);
    const client = new Client({ name: "test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.callTool({ name: "execute_trade", arguments: { quoteId: "123e4567-e89b-12d3-a456-426614174000" } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("read-only mode");
    await client.close(); await server.close();
  });
});
