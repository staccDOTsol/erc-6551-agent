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
const SELL = D.assets[1].address;
const BUY = D.assets[2].address;
const AMOUNT = 1000n;

function harness(walletType: "eoa" | "ccff00-erc6551") {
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
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 100n }),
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
    expiresAt: Date.now() + 60_000,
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
    buildTradeCall: vi.fn(() => ({
      target: D.lifiDiamond,
      value: 0n,
      calldata: validated.calldata,
      contractRequest: { address: D.lifiDiamond, abi: [], functionName: "swap", args: [], account: OWNER },
    })),
    assertTradeAllowed: vi.fn().mockResolvedValue(undefined),
    findTradeAsset: vi.fn((address: string) => ({ symbol: address.toLowerCase() === SELL.toLowerCase() ? "AAPL" : "AMZN", address, decimals: 18 })),
  };
  const ledger = new SqliteTradeLedger(join(mkdtempSync(join(tmpdir(), "caller-signed-trade-")), "state.sqlite"));
  const service = new StonkTradeService(adapter as never, { confirmations: 2 } as never, ledger, {} as never, publicClient as never);
  return { service, state, ledger, publicClient };
}

describe("caller-signed CCFF00 trades", () => {
  it("returns a direct unsigned approval for a parent EOA", async () => {
    const { service } = harness("eoa");
    const prepared = await service.prepareExternal("quote-eoa");
    expect(prepared).toMatchObject({ tradeId: "quote-eoa", status: "prepared", step: "approval-exact" });
    expect(prepared.transaction).toMatchObject({ chainId: D.chainId, from: OWNER, to: SELL, value: "0", estimatedGas: "50000" });
  });

  it("returns the canonical outer execute transaction for a CCFF00 wallet", async () => {
    const { service } = harness("ccff00-erc6551");
    const prepared = await service.prepareExternal("quote-tba");
    expect(prepared.transaction).toMatchObject({ chainId: D.chainId, from: OWNER, to: TBA, value: "0" });
    const decoded = decodeFunctionData({ abi: ccff00AccountAbi, data: prepared.transaction.calldata });
    expect(decoded).toMatchObject({ functionName: "execute" });
    expect(decoded.args).toEqual([SELL, 0n, expect.any(String), 0]);
  });

  it("verifies each submitted transaction and advances from approval to swap", async () => {
    const { service, state, ledger } = harness("eoa");
    const approval = await service.prepareExternal("quote-sequence");
    state.transaction = { from: approval.transaction.from, to: approval.transaction.to, input: approval.transaction.calldata, value: 0n };
    state.allowance = AMOUNT;
    const swap = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"aa".repeat(32)}` });
    expect(swap).toMatchObject({ status: "prepared", step: "swap", transaction: { from: OWNER, to: D.lifiDiamond } });
    const swapTransaction = (swap as Awaited<ReturnType<typeof service.prepareExternal>>).transaction;
    state.transaction = { from: swapTransaction.from, to: swapTransaction.to, input: swapTransaction.calldata, value: 0n };
    state.allowance = 0n;
    state.sell = 1000n;
    state.buy = 1050n;
    const verified = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"bb".repeat(32)}` });
    expect(verified).toMatchObject({ status: "balance_verified", soldRaw: "1000", boughtRaw: "950" });
    expect(ledger.getTrade(approval.tradeId).status).toBe("balance_verified");
  });

  it("returns reset then exact approval when a different allowance exists", async () => {
    const { service, state } = harness("eoa");
    state.allowance = 500n;
    const reset = await service.prepareExternal("quote-reset");
    expect(reset.step).toBe("approval-reset");
    state.transaction = { from: reset.transaction.from, to: reset.transaction.to, input: reset.transaction.calldata, value: 0n };
    state.allowance = 0n;
    const approval = await service.confirmExternal({ tradeId: reset.tradeId, transactionHash: `0x${"cc".repeat(32)}` });
    expect(approval).toMatchObject({ status: "prepared", step: "approval-exact" });
  });

  it("advances canonical TBA approval to an outer execute swap", async () => {
    const { service, state } = harness("ccff00-erc6551");
    const approval = await service.prepareExternal("quote-tba-sequence");
    state.transaction = { from: approval.transaction.from, to: approval.transaction.to, input: approval.transaction.calldata, value: 0n };
    state.allowance = AMOUNT;
    const swap = await service.confirmExternal({ tradeId: approval.tradeId, transactionHash: `0x${"ee".repeat(32)}` });
    const transaction = (swap as Awaited<ReturnType<typeof service.prepareExternal>>).transaction;
    expect(transaction).toMatchObject({ from: OWNER, to: TBA, value: "0" });
    const decoded = decodeFunctionData({ abi: ccff00AccountAbi, data: transaction.calldata });
    expect(decoded.args).toEqual([D.lifiDiamond, 0n, "0x12345678", 0]);
  });

  it("rejects a hash whose transaction differs from the prepared step", async () => {
    const { service, state, ledger } = harness("eoa");
    const prepared = await service.prepareExternal("quote-mismatch");
    expect(await service.status(prepared.tradeId)).toMatchObject({ externalStep: { step: "approval-exact", status: "prepared" } });
    state.transaction = { from: prepared.transaction.from, to: BUY, input: prepared.transaction.calldata, value: 0n };
    await expect(service.confirmExternal({ tradeId: prepared.tradeId, transactionHash: `0x${"dd".repeat(32)}` })).rejects.toThrow(/does not match/i);
    expect(ledger.getPendingExternalStep(prepared.tradeId)).toMatchObject({ status: "prepared", transactionHash: undefined });
  });
});
