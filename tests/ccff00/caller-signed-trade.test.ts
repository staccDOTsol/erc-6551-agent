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

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData } from "viem";
import { Ccff00WalletDriver } from "../../src/wallets/drivers/ccff00-erc6551.js";
import { ccff00AccountAbi } from "../../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";
import { SqliteTradeLedger } from "../../src/state/trade-ledger.js";
import { StonkTradeService } from "../../src/services/trade.js";

const OWNER = "0x1111111111111111111111111111111111111111";
const TBA = "0x2222222222222222222222222222222222222222";
const SELL = "0x6666666666666666666666666666666666666666" as const;
const BUY = "0x7777777777777777777777777777777777777777" as const;
const AMOUNT = 1000n;
const ACCESS = "caller-signed-operation-access-token-0001";
const BLOCK_HASH = `0x${"ab".repeat(32)}` as const;

function harness(walletType: "eoa" | "ccff00-erc6551", nearExpiry = false) {
  const state: {
    allowance: bigint;
    sell: bigint;
    buy: bigint;
    transaction?: { from: string; to: string; input: string; value: bigint };
  } = { allowance: 0n, sell: 2000n, buy: 100n };
  const publicClient = {
    getChainId: vi.fn().mockResolvedValue(D.chainId),
    readContract: vi.fn(async (request: { address: string; functionName: string }) => {
      if (request.functionName === "allowance") return state.allowance;
      if (request.functionName === "balanceOf") return request.address.toLowerCase() === SELL.toLowerCase() ? state.sell : state.buy;
      throw new Error(`unexpected read ${request.functionName}`);
    }),
    simulateContract: vi.fn(async (request: object) => ({ request })),
    estimateContractGas: vi.fn().mockResolvedValue(50_000n),
    getTransaction: vi.fn(async () => state.transaction),
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 100n, blockHash: BLOCK_HASH }),
    getBlock: vi.fn().mockResolvedValue({ number: 100n, hash: BLOCK_HASH }),
  };
  const walletDriver = new Ccff00WalletDriver(publicClient as never, async () => ({
    tokenId: 9751n,
    owner: OWNER,
    canonicalTba: TBA,
    nftTba: TBA,
    registryTba: TBA,
    deployed: true,
    codeBytes: 173,
    activationRequired: false,
  }));
  const validated = {
    raw: {},
    request: { tba: walletType === "eoa" ? OWNER : TBA, sellToken: SELL, buyToken: BUY, sellAmountRaw: AMOUNT, maxSlippageBps: 100, quotedAt: Date.now() },
    calldata: "0x12345678",
    minimumOutputRaw: 900n,
    estimatedOutputRaw: 950n,
    outerSelector: "0x12345678",
    routeFingerprint: "route",
    expiresAt: Date.now() + (nearExpiry ? 1_000 : 60_000),
  } as const;
  const persisted = {
    request: {
      tokenId: "9751",
      tba: walletType === "eoa" ? OWNER : TBA,
      controller: OWNER,
      canonicalTba: TBA,
      walletType,
      sellToken: SELL,
      buyToken: BUY,
      sellAmountRaw: AMOUNT.toString(),
      maxSlippageBps: 100,
      quotedAt: Date.now(),
    },
  };
  const adapter = {
    id: "ccff00",
    lifiDiamond: D.lifiDiamond,
    accountExecution: "execute",
    walletDriver,
    loadQuote: vi.fn(() => ({ persisted, validated })),
    getQuote: vi.fn().mockResolvedValue({ quoteId: "refreshed-quote" }),
    assertQuoteAccess: vi.fn((_quoteId: string, token: string) => { if (token !== ACCESS) throw new Error("Operation access denied."); }),
    buildTradeCall: vi.fn(() => ({
      target: D.lifiDiamond,
      value: 0n,
      calldata: validated.calldata,
      contractRequest: { address: D.lifiDiamond, abi: [], functionName: "swap", args: [], account: OWNER },
    })),
    assertTradeWalletEligible: vi.fn().mockResolvedValue(undefined),
    assertTradeAllowed: vi.fn().mockResolvedValue(undefined),
    findTradeAsset: vi.fn((address: string) => ({ symbol: address.toLowerCase() === SELL.toLowerCase() ? "AAPL" : "AMZN", address, decimals: 18 })),
  };
  const ledger = new SqliteTradeLedger(join(mkdtempSync(join(tmpdir(), "caller-signed-trade-")), "state.sqlite"));
  const service = new StonkTradeService(adapter as never, { confirmations: 2 } as never, ledger, {} as never, publicClient as never);
  return { service, state, ledger, publicClient, adapter };
}

describe("caller-signed CCFF00 trades", () => {
  it("simulates a parent quote as a direct EOA transaction", async () => {
    const { service, publicClient } = harness("eoa");
    const result = await service.simulate("quote-eoa-simulation", ACCESS);
    expect(result).toMatchObject({ walletType: "eoa", walletAddress: OWNER });
    expect(publicClient.simulateContract).toHaveBeenCalledWith(expect.objectContaining({ address: SELL, account: OWNER }));
    expect(publicClient.simulateContract).not.toHaveBeenCalledWith(expect.objectContaining({ address: TBA }));
  });

  it("requires the operation access token before preparing a private trade", async () => {
    const { service, ledger } = harness("eoa");
    await expect(service.prepareExternal("quote-private", "wrong-token")).rejects.toThrow(/operation access denied/i);
    expect(() => ledger.getTrade("quote-private")).toThrow(/not found/i);
    await expect(service.prepareExternal("quote-private", ACCESS)).resolves.toMatchObject({ status: "prepared" });
  });

  it("refreshes a parent quote against the persisted parent instead of the originally selected Square", async () => {
    const { service, state, adapter } = harness("eoa", true);
    state.allowance = AMOUNT;
    await expect(service.prepareExternal("quote-parent-refresh", ACCESS)).resolves.toMatchObject({ step: "swap", transaction: { from: OWNER } });
    expect(adapter.getQuote).toHaveBeenCalledWith(expect.objectContaining({ walletType: "eoa", parentAddress: OWNER, canonicalTba: TBA }));
  });

  it("prepares an explicit ERC-20 swap without invoking Blockscout discovery", async () => {
    const h = harness("eoa");
    const discovery = vi.fn().mockRejectedValue(new Error("Blockscout offline"));
    (h.adapter as any).getActivity = discovery;
    h.state.allowance = AMOUNT;
    await expect(h.service.prepareExternal("quote-parent", ACCESS)).resolves.toMatchObject({ step: "swap", transaction: { from: OWNER } });
    expect(discovery).not.toHaveBeenCalled();
  });

  it("returns a direct unsigned approval for a parent EOA", async () => {
    const { service } = harness("eoa");
    const prepared = await service.prepareExternal("quote-eoa", ACCESS);
    expect(prepared).toMatchObject({ tradeId: "quote-eoa", status: "prepared", step: "approval-exact" });
    expect(prepared.transaction).toMatchObject({ chainId: D.chainId, from: OWNER, to: SELL, value: "0", estimatedGas: "50000" });
  });

  it("returns the canonical outer execute transaction for a CCFF00 wallet", async () => {
    const { service } = harness("ccff00-erc6551");
    const prepared = await service.prepareExternal("quote-tba", ACCESS);
    expect(prepared.transaction).toMatchObject({ chainId: D.chainId, from: OWNER, to: TBA, value: "0" });
    const decoded = decodeFunctionData({ abi: ccff00AccountAbi, data: prepared.transaction.calldata });
    expect(decoded).toMatchObject({ functionName: "execute" });
    expect(decoded.args).toEqual([SELL, 0n, expect.any(String), 0]);
  });

  it("verifies each submitted transaction and advances from approval to swap", async () => {
    const { service, state, ledger } = harness("eoa");
    const approval = await service.prepareExternal("quote-sequence", ACCESS);
    state.transaction = { from: approval.transaction.from, to: approval.transaction.to, input: approval.transaction.calldata, value: 0n };
    state.allowance = AMOUNT;
    const swap = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"aa".repeat(32)}`, operationAccessToken: ACCESS });
    expect(swap).toMatchObject({ status: "prepared", step: "swap", transaction: { from: OWNER, to: D.lifiDiamond } });
    const swapTransaction = (swap as Awaited<ReturnType<typeof service.prepareExternal>>).transaction;
    state.transaction = { from: swapTransaction.from, to: swapTransaction.to, input: swapTransaction.calldata, value: 0n };
    state.allowance = 0n;
    state.sell = 1000n;
    state.buy = 1050n;
    const verified = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"bb".repeat(32)}`, operationAccessToken: ACCESS });
    expect(verified).toMatchObject({ status: "balance_verified", soldRaw: "1000", boughtRaw: "950" });
    expect(ledger.getTrade(approval.tradeId).status).toBe("balance_verified");
  });

  it("returns reset then exact approval when a different allowance exists", async () => {
    const { service, state } = harness("eoa");
    state.allowance = 500n;
    const reset = await service.prepareExternal("quote-reset", ACCESS);
    expect(reset.step).toBe("approval-reset");
    state.transaction = { from: reset.transaction.from, to: reset.transaction.to, input: reset.transaction.calldata, value: 0n };
    state.allowance = 0n;
    const approval = await service.confirmExternal({ tradeId: reset.tradeId, transactionHash: `0x${"cc".repeat(32)}`, operationAccessToken: ACCESS });
    expect(approval).toMatchObject({ status: "prepared", step: "approval-exact" });
  });

  it("reconciles an already-broadcast parent step before denying the next step after membership loss", async () => {
    const { service, state, ledger, adapter } = harness("eoa");
    const approval = await service.prepareExternal("quote-membership-loss", ACCESS);
    state.transaction = { from: approval.transaction.from, to: approval.transaction.to, input: approval.transaction.calldata, value: 0n };
    state.allowance = AMOUNT;
    adapter.assertTradeWalletEligible.mockRejectedValueOnce(new Error("Parent wallet must currently own at least one CCFF00 Square."));
    await expect(service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"fa".repeat(32)}`, operationAccessToken: ACCESS })).rejects.toThrow(/at least one CCFF00 Square/i);
    expect(ledger.getPendingExternalStep(approval.tradeId)).toBeUndefined();
  });

  it("advances canonical TBA approval to an outer execute swap", async () => {
    const { service, state } = harness("ccff00-erc6551");
    const approval = await service.prepareExternal("quote-tba-sequence", ACCESS);
    state.transaction = { from: approval.transaction.from, to: approval.transaction.to, input: approval.transaction.calldata, value: 0n };
    state.allowance = AMOUNT;
    const swap = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"ee".repeat(32)}`, operationAccessToken: ACCESS });
    const transaction = (swap as Awaited<ReturnType<typeof service.prepareExternal>>).transaction;
    expect(transaction).toMatchObject({ from: OWNER, to: TBA, value: "0" });
    const decoded = decodeFunctionData({ abi: ccff00AccountAbi, data: transaction.calldata });
    expect(decoded.args).toEqual([D.lifiDiamond, 0n, "0x12345678", 0]);
  });

  it("rejects a hash whose transaction differs from the prepared step", async () => {
    const { service, state, ledger } = harness("eoa");
    const prepared = await service.prepareExternal("quote-mismatch", ACCESS);
    expect(await service.status(prepared.tradeId, ACCESS)).toMatchObject({ externalStep: { step: "approval-exact", status: "prepared" } });
    state.transaction = { from: prepared.transaction.from, to: BUY, input: prepared.transaction.calldata, value: 0n };
    await expect(service.confirmExternal({ tradeId: prepared.tradeId, transactionHash: `0x${"dd".repeat(32)}`, operationAccessToken: ACCESS })).rejects.toThrow(/does not match/i);
    expect(ledger.getPendingExternalStep(prepared.tradeId)).toMatchObject({ status: "prepared", transactionHash: undefined });
  });
});
