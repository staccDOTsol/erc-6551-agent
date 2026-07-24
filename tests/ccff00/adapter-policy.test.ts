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

describe("CCFF00 adapter surface and lock", () => {
  it("preserves the nine Neon tools and adds only focused mint tools", async () => {
    const server = createMcpServer({ adapter: { id: "ccff00" } as never, trades: {} as never, mints: {} as never });
    const client = new Client({ name: "test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...names, ...mintNames].sort());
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
    const adapter = new Ccff00Adapter({} as never, {} as never, {} as never);
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, deployed: true } as never);
    await expect(adapter.resolveTradeWallet(9751n, "eoa")).resolves.toMatchObject({ walletType: "eoa", controller: owner, walletAddress: owner, canonicalTba });
    await expect(adapter.resolveTradeWallet(9751n, "ccff00-erc6551")).resolves.toMatchObject({ walletType: "ccff00-erc6551", controller: owner, walletAddress: canonicalTba, canonicalTba });
  });

  it("requests an EOA trade quote for the parent address instead of the TBA", async () => {
    const owner = "0x1111111111111111111111111111111111111111";
    const canonicalTba = "0x2222222222222222222222222222222222222222";
    let requestedUrl = "";
    const publicClient = { readContract: vi.fn(async ({ functionName }: { functionName: string }) => functionName === "tradingEnabled" ? true : 10_000n) };
    const fetcher = vi.fn(async (url: string) => { requestedUrl = url; return { ok: true, json: async () => ({}) }; });
    const adapter = new Ccff00Adapter(publicClient as never, { maxRaw: { AAPL: 10_000n }, maxSlippageBps: 100, allowedNestedTargets: new Set(), allowedNestedSelectors: new Set() } as never, {} as never, fetcher as never);
    vi.spyOn(adapter, "resolveAccount").mockResolvedValue({ tokenId: 9751n, owner, canonicalTba, deployed: true } as never);
    await expect(adapter.getQuote({ tokenId: "9751", walletType: "eoa", sellToken: D.assets[1].address, buyToken: D.assets[2].address, sellAmountRaw: "1000", maxSlippageBps: 100 })).rejects.toThrow();
    expect(new URL(requestedUrl).searchParams.get("fromAddress")).toBe(owner);
    expect(new URL(requestedUrl).searchParams.get("toAddress")).toBe(owner);
  });
});
