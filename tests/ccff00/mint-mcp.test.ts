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
import { createMcpServer } from "../../src/mcp/server.js";

const existing = ["get_neon_wallet", "get_neon_assets", "get_neon_balances", "get_neon_activity", "get_neon_trade_quote", "simulate_neon_trade", "prepare_neon_trade", "confirm_neon_trade", "execute_neon_trade", "get_neon_trade_status", "post_neon_trade_to_x"];
const mint = ["prepare_ccff00_mint", "simulate_ccff00_mint", "execute_ccff00_mint", "recover_ccff00_mint", "get_ccff00_mint_status"];
const wallet = ["get_wallet_token", "discover_wallet_tokens", "get_wallet_nft", "discover_wallet_nfts", "prepare_wallet_action", "confirm_wallet_action", "get_wallet_action_status"];
const thirdPartyMint = ["list_nft_mint_profiles", "prepare_nft_mint", "confirm_nft_mint", "get_nft_mint_status"];
const marketplace = ["prepare_marketplace_fulfillment", "prepare_marketplace_order_signature", "prepare_marketplace_cancellation", "prepare_marketplace_approval", "confirm_marketplace_action", "get_marketplace_action_status"];

async function withClient(context: any, run: (client: Client) => Promise<void>) {
  const server = createMcpServer(context);
  const client = new Client({ name: "test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  try { await run(client); } finally { await client.close(); await server.close(); }
}

describe("CCFF00 mint MCP surface", () => {
  it("preserves all nine Neon tools and adds only the five mint lifecycle tools", async () => {
    await withClient({ adapter: { id: "ccff00" }, trades: {}, mints: {} }, async (client) => {
      expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...existing, ...mint, ...wallet, ...thirdPartyMint, ...marketplace].sort());
    });
  });

  it("uses the configured agent EOA for preparation and delegates all lifecycle calls", async () => {
    const mints = {
      prepare: vi.fn().mockResolvedValue({ operationId: "op" }),
      simulate: vi.fn().mockResolvedValue({ status: "simulated" }),
      execute: vi.fn().mockResolvedValue({ status: "verified" }),
      recover: vi.fn().mockResolvedValue({ status: "submitted" }),
      status: vi.fn().mockReturnValue({ status: "verified" }),
    };
    const account = { address: "0x2222222222222222222222222222222222222222" };
    const operationAccessToken = "operation-access-token-with-at-least-32-characters";
    await withClient({ adapter: { id: "ccff00" }, trades: {}, mints, account }, async (client) => {
      await client.callTool({ name: "prepare_ccff00_mint", arguments: { quantity: "2" } });
      await client.callTool({ name: "simulate_ccff00_mint", arguments: { operationId: "11111111-1111-4111-8111-111111111111", operationAccessToken } });
      await client.callTool({ name: "execute_ccff00_mint", arguments: { operationId: "11111111-1111-4111-8111-111111111111", operationAccessToken } });
      await client.callTool({ name: "recover_ccff00_mint", arguments: { operationIdOrHash: "op", operationAccessToken } });
      await client.callTool({ name: "get_ccff00_mint_status", arguments: { operationIdOrHash: "op", operationAccessToken } });
    });
    expect(mints.prepare).toHaveBeenCalledWith({ parentWallet: account.address, quantity: 2n, submissionMode: "agent-controlled" });
    expect(mints.simulate).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", operationAccessToken);
    expect(mints.execute).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", operationAccessToken);
    expect(mints.recover).toHaveBeenCalledWith("op", operationAccessToken);
    expect(mints.status).toHaveBeenCalledWith("op", operationAccessToken);
  });
});
