/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../../src/mcp/server.js";

async function withClient(context: any, run: (client: Client) => Promise<void>) {
  const server = createMcpServer(context);
  const client = new Client({ name: "stage2-test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  try { await run(client); } finally { await client.close(); await server.close(); }
}

describe("open wallet MCP tools", () => {
  it("delegates reads, transfers, WETH actions, confirmation, and isolated status", async () => {
    const wallets = {
      getToken: vi.fn().mockResolvedValue({}), discoverTokens: vi.fn().mockResolvedValue({ assets: [] }),
      getNft: vi.fn().mockResolvedValue({}), discoverNfts: vi.fn().mockResolvedValue({ assets: [] }),
      prepare: vi.fn().mockResolvedValue({ operationId: "op" }), confirm: vi.fn().mockResolvedValue({ status: "verified" }), status: vi.fn().mockReturnValue({ status: "prepared" }),
    };
    const access = "operation-access-token-with-at-least-32-characters";
    await withClient({ adapter: { id: "ccff00" }, trades: {}, wallets }, async (client) => {
      await client.callTool({ name: "get_wallet_token", arguments: { tokenId: "9751", walletType: "eoa", tokenAddress: "0x3333333333333333333333333333333333333333" } });
      await client.callTool({ name: "discover_wallet_tokens", arguments: { tokenId: "9751", walletType: "ccff00-erc6551" } });
      await client.callTool({ name: "get_wallet_nft", arguments: { tokenId: "9751", walletType: "eoa", standard: "ERC-721", collection: "0x4444444444444444444444444444444444444444", assetTokenId: "0" } });
      await client.callTool({ name: "discover_wallet_nfts", arguments: { tokenId: "9751", walletType: "eoa" } });
      await client.callTool({ name: "prepare_wallet_action", arguments: { tokenId: "9751", walletType: "eoa", action: "wrap", amountRaw: "100" } });
      await client.callTool({ name: "confirm_wallet_action", arguments: { operationId: "11111111-1111-4111-8111-111111111111", operationAccessToken: access, transactionHash: `0x${"11".repeat(32)}` } });
      await client.callTool({ name: "get_wallet_action_status", arguments: { operationIdOrHash: "op", operationAccessToken: access } });
    });
    expect(wallets.getToken).toHaveBeenCalledOnce();
    expect(wallets.discoverTokens).toHaveBeenCalledOnce();
    expect(wallets.getNft).toHaveBeenCalledOnce();
    expect(wallets.discoverNfts).toHaveBeenCalledOnce();
    expect(wallets.prepare).toHaveBeenCalledWith(expect.objectContaining({ action: "wrap", walletType: "eoa", amountRaw: "100" }));
    expect(wallets.confirm).toHaveBeenCalledWith(expect.objectContaining({ operationAccessToken: access }));
    expect(wallets.status).toHaveBeenCalledWith("op", access);
  });
});
