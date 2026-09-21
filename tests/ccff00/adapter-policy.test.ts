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
import { Ccff00Adapter } from "../../src/adapters/ccff00/adapter.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

const names = ["get_neon_wallet", "get_neon_assets", "get_neon_balances", "get_neon_activity", "get_neon_trade_quote", "simulate_neon_trade", "prepare_neon_trade", "confirm_neon_trade", "execute_neon_trade", "get_neon_trade_status", "post_neon_trade_to_x"];
const mintNames = ["prepare_ccff00_mint", "simulate_ccff00_mint", "execute_ccff00_mint", "recover_ccff00_mint", "get_ccff00_mint_status"];
const walletNames = ["get_wallet_token", "discover_wallet_tokens", "get_wallet_nft", "discover_wallet_nfts", "prepare_wallet_action", "confirm_wallet_action", "get_wallet_action_status"];
const thirdPartyMintNames = ["list_nft_mint_profiles", "prepare_nft_mint", "confirm_nft_mint", "get_nft_mint_status"];
const marketplaceNames = ["prepare_marketplace_fulfillment", "prepare_marketplace_order_signature", "prepare_marketplace_cancellation", "prepare_marketplace_approval", "confirm_marketplace_action", "get_marketplace_action_status"];

describe("CCFF00 adapter surface and lock", () => {
  it("preserves Stage 1 tools and adds only focused open-wallet tools", async () => {
    const server = createMcpServer({ adapter: { id: "ccff00" } as never, trades: {} as never, mints: {} as never });
    const client = new Client({ name: "test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...names, ...mintNames, ...walletNames, ...thirdPartyMintNames, ...marketplaceNames].sort());
    await client.close(); await server.close();
  });

  it("passes explicit wallet mode to reads and operation access to trade lifecycle tools", async () => {
    const adapter = {
      id: "ccff00",
      getAssets: vi.fn().mockResolvedValue({}),
      getBalances: vi.fn().mockResolvedValue([]),
      getActivity: vi.fn().mockResolvedValue({ items: [] }),
      tradingEnabled: vi.fn().mockResolvedValue(true),
    };
    const trades = {
      simulate: vi.fn().mockResolvedValue({}),
      prepareExternal: vi.fn().mockResolvedValue({}),
      confirmExternal: vi.fn().mockResolvedValue({}),
      status: vi.fn().mockResolvedValue({}),
    };
    const server = createMcpServer({ adapter: adapter as never, trades: trades as never });
    const client = new Client({ name: "test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    const operationAccessToken = "operation-access-token-with-at-least-32-characters";
    await client.callTool({ name: "get_neon_assets", arguments: { tokenId: "9751", walletType: "eoa" } });
    await client.callTool({ name: "get_neon_balances", arguments: { tokenId: "9751", walletType: "eoa" } });
    await client.callTool({ name: "get_neon_activity", arguments: { tokenId: "9751", walletType: "eoa" } });
    await client.callTool({ name: "simulate_neon_trade", arguments: { quoteId: "11111111-1111-4111-8111-111111111111", operationAccessToken } });
    await client.callTool({ name: "prepare_neon_trade", arguments: { quoteId: "11111111-1111-4111-8111-111111111111", operationAccessToken } });
    await client.callTool({ name: "get_neon_trade_status", arguments: { tradeIdOrHash: "trade", operationAccessToken } });
    expect(adapter.getAssets).toHaveBeenCalledWith(9751n, "eoa");
    expect(adapter.getBalances).toHaveBeenCalledWith(9751n, "eoa");
    expect(adapter.getActivity).toHaveBeenCalledWith(9751n, "eoa");
    expect(trades.simulate).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", operationAccessToken);
    expect(trades.prepareExternal).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", operationAccessToken);
    expect(trades.status).toHaveBeenCalledWith("trade", operationAccessToken);
    await client.close(); await server.close();
  });

  it("blocks any CCFF00-involving trade while tradingEnabled is false", async () => {
    const publicClient = { readContract: async (request: { functionName: string }) => request.functionName === "tradingEnabled" ? false : 0n };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    await expect(adapter.assertTradeAllowed(D.token, D.assets[1].address)).rejects.toThrow(/locked onchain/);
  });

  it("keeps approved non-CCFF00 assets usable while CCFF00 is locked", async () => {
    const publicClient = { readContract: async () => false };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    await expect(adapter.assertTradeAllowed(D.assets[1].address, D.assets[2].address)).resolves.toBeUndefined();
  });

  it("selects either the parent EOA or canonical TBA as the trade wallet", async () => {
    const publicClient = { readContract: vi.fn().mockResolvedValue(1n) };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, nftTba: canonicalTba, registryTba: canonicalTba, deployed: true, codeBytes: 173, activationRequired: false } as never);
    await expect(adapter.resolveTradeWallet(9751n, "eoa")).resolves.toMatchObject({ walletType: "eoa", controller: owner, walletAddress: owner, canonicalTba });
    expect(publicClient.readContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: "balanceOf", args: [owner] }));
    await expect(adapter.resolveTradeWallet(9751n, "ccff00-erc6551")).resolves.toMatchObject({ walletType: "ccff00-erc6551", controller: owner, walletAddress: canonicalTba, canonicalTba, nftTba: canonicalTba, registryTba: canonicalTba, codeBytes: 173 });
  });

  it("denies parent mode when the resolved parent no longer owns any Square", async () => {
    const adapter = new Ccff00Adapter({ readContract: vi.fn().mockResolvedValue(0n) } as never, {} as never, {} as never);
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner: "0x1111111111111111111111111111111111111111", canonicalTba: "0x2222222222222222222222222222222222222222", deployed: true } as never);
    await expect(adapter.resolveTradeWallet(9751n, "eoa")).rejects.toThrow(/at least one CCFF00 Square/i);
  });

  it("reads balances from the explicitly selected parent or Square wallet", async () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    const observedOwners: string[] = [];
    const publicClient = { readContract: vi.fn(async ({ functionName, args }: { functionName: string; args?: readonly string[] }) => {
      if (functionName === "balanceOf" && args?.[0]) observedOwners.push(args[0]);
      return 1n;
    }) };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, deployed: true } as never);
    await adapter.getBalances(9751n, "eoa");
    await adapter.getBalances(9751n, "ccff00-erc6551");
    expect(observedOwners.slice(1, 5)).toEqual([owner, owner, owner, owner]);
    expect(observedOwners.slice(5, 9)).toEqual([canonicalTba, canonicalTba, canonicalTba, canonicalTba]);
  });

  it("requests an EOA trade quote for the parent address instead of the TBA", async () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    let requestedUrl = "";
    const publicClient = {
      getCode: vi.fn().mockResolvedValue("0x1234"),
      readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
        if (functionName === "tradingEnabled") return true;
        if (functionName === "decimals") return 18;
        if (functionName === "symbol") return "OPEN";
        if (functionName === "name") return "Open Token";
        if (functionName === "balanceOf") return 10_000n;
        throw new Error(`unexpected ${functionName}`);
      }),
    };
    const fetcher = vi.fn(async (url: string) => { requestedUrl = url; return { ok: true, json: async () => ({}) }; });
    const adapter = new Ccff00Adapter(publicClient as never, { maxRaw: { AAPL: 10_000n }, maxSlippageBps: 100, allowedNestedTargets: new Set(), allowedNestedSelectors: new Set() } as never, {} as never, fetcher as never);
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, deployed: true } as never);
    await expect(adapter.getQuote({ tokenId: "9751", walletType: "eoa", sellToken: D.assets[1].address, buyToken: D.assets[2].address, sellAmountRaw: "1000", maxSlippageBps: 100 })).rejects.toThrow();
    expect(new URL(requestedUrl).searchParams.get("fromAddress")).toBe(owner);
    expect(new URL(requestedUrl).searchParams.get("toAddress")).toBe(owner);
  });

  it("admits an arbitrary ERC-20 to route discovery and reports no_supported_route without forbidding the asset", async () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    const arbitrarySell = "0x3333333333333333333333333333333333333333";
    const arbitraryBuy = "0x4444444444444444444444444444444444444444";
    const publicClient = {
      getCode: vi.fn().mockResolvedValue("0x1234"),
      readContract: vi.fn(async ({ functionName }: { functionName: string }) => functionName === "decimals" ? 6 : functionName === "balanceOf" ? 10_000n : functionName === "symbol" ? "AAPL" : functionName === "name" ? "Ticker Spoof Token" : true),
    };
    const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    const adapter = new Ccff00Adapter(publicClient as never, { maxRaw: { AAPL: 1n }, maxSlippageBps: 100, allowedNestedTargets: new Set(), allowedNestedSelectors: new Set() } as never, {} as never, fetcher as never);
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, deployed: true } as never);
    await expect(adapter.getQuote({ tokenId: "9751", walletType: "eoa", sellToken: arbitrarySell, buyToken: arbitraryBuy, sellAmountRaw: "1000", maxSlippageBps: 100 })).rejects.toThrow(/no_supported_route/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
