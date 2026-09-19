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
import { decodeFunctionData, type Address, type Hash, type Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { erc20Abi } from "../src/adapters/stonkbrokers/abis.js";
import { STONKBROKERS_DEPLOYMENT as D } from "../src/adapters/stonkbrokers/deployment.js";
import type { ValidatedQuote } from "../src/adapters/stonkbrokers/swap-policy.js";
import { loadConfig } from "../src/env.js";
import { StonkTradeService } from "../src/services/trade.js";
import { outerExecuteRequest } from "../src/services/outer-call.js";
import { SqliteTradeLedger } from "../src/state/trade-ledger.js";
import { SerializedWriteCoordinator } from "../src/state/write-coordinator.js";

const quoteId = "123e4567-e89b-12d3-a456-426614174000";
const refreshedQuoteId = "223e4567-e89b-12d3-a456-426614174000";
const owner = "0xb668382cF44038a3E8140E789060F6A809787CDa" as Address;
const otherOwner = "0x1111111111111111111111111111111111111111" as Address;
const tba = "0x40Cf93Fc818e0Fc122F949fE71a629E77525FC6B" as Address;
const sell = D.stocks[0].address;
const buy = D.stocks[1].address;
const approvalHash = `0x${"11".repeat(32)}` as Hash;
const swapHash = `0x${"22".repeat(32)}` as Hash;
const cleanupHash = `0x${"33".repeat(32)}` as Hash;
const blockHash = `0x${"ab".repeat(32)}` as Hash;

interface HarnessOptions {
  statePath?: string;
  ownerAtResolve?: (call: number) => Address;
  swapWriteError?: Error;
  initialQuote?: Partial<ValidatedQuote>;
  refreshedQuote?: Partial<ValidatedQuote>;
  approvalReceiptError?: Error;
  swapReceiptError?: Error;
  cleanupReceiptError?: Error;
  postReceiptReadError?: Error;
  residualAllowance?: bigint;
}

function validatedQuote(overrides: Partial<ValidatedQuote> = {}): ValidatedQuote {
  return {
    raw: {},
    request: { tba, sellToken: sell, buyToken: buy, sellAmountRaw: 1_000n, maxSlippageBps: 100, quotedAt: Date.now() },
    calldata: "0x1234" as Hex,
    minimumOutputRaw: 900n,
    estimatedOutputRaw: 950n,
    outerSelector: D.approvedOuterSelector,
    routeFingerprint: "fee:fee:0x332d746b|dex:dex:0x46ec278a",
    expiresAt: Date.now() + 60_000,
    ...overrides,
  };
}

function harness(options: HarnessOptions = {}) {
  const statePath = options.statePath ?? join(mkdtempSync(join(tmpdir(), "erc6551-execute-")), "state.sqlite");
  const ledger = new SqliteTradeLedger(statePath);
  const state = { allowance: 0n, sellBalance: 2_000n, buyBalance: 0n };
  const initial = validatedQuote(options.initialQuote);
  const refreshedValidated = validatedQuote(options.refreshedQuote);
  let resolveCalls = 0;
  let writes = 0;
  let swapReceiptConfirmed = false;
  const adapter = {
    lifiDiamond: D.lifiDiamond,
    assertTradeAllowed: vi.fn(async () => undefined),
    outerExecuteRequest,
    findTradeAsset: (address: string) => D.stocks.find((stock) => stock.address.toLowerCase() === address.toLowerCase())!,
    formatTradePost: () => "test",
    loadQuote: vi.fn((id: string) => ({
      persisted: { request: { tokenId: "4444", tba, sellToken: sell, buyToken: buy, sellAmountRaw: "1000", maxSlippageBps: 100, quotedAt: initial.request.quotedAt }, raw: {} },
      validated: id === refreshedQuoteId ? refreshedValidated : initial,
    })),
    resolveAccount: vi.fn(async () => {
      resolveCalls += 1;
      return { tokenId: 4444n, owner: options.ownerAtResolve?.(resolveCalls) ?? owner, canonicalTba: tba, deployed: true };
    }),
    getQuote: vi.fn(async () => ({ quoteId: refreshedQuoteId })),
  };
  const publicClient = {
    readContract: vi.fn(async ({ address, functionName }: { address: Address; functionName: string }) => {
      if (swapReceiptConfirmed && options.postReceiptReadError) throw options.postReceiptReadError;
      if (functionName === "allowance") return state.allowance;
      if (functionName === "balanceOf") return address.toLowerCase() === sell.toLowerCase() ? state.sellBalance : state.buyBalance;
      throw new Error(`Unexpected read ${functionName}`);
    }),
    simulateContract: vi.fn(async (request: unknown) => ({ request })),
    estimateContractGas: vi.fn(async () => 100_000n),
    waitForTransactionReceipt: vi.fn(async ({ hash }: { hash: Hash }) => {
      if (hash === approvalHash && options.approvalReceiptError) throw options.approvalReceiptError;
      if (hash === cleanupHash && options.cleanupReceiptError) throw options.cleanupReceiptError;
      if (hash === swapHash && options.swapReceiptError) throw options.swapReceiptError;
      if (hash === swapHash) swapReceiptConfirmed = true;
      return { status: "success", blockNumber: hash === swapHash ? 200n : 199n, blockHash };
    }),
    getTransactionReceipt: vi.fn(async () => ({ status: "success", blockNumber: 200n, blockHash })),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ number: blockNumber, hash: blockHash })),
  };
  const walletClient = {
    writeContract: vi.fn(async (request: { args: readonly [Address, bigint, Hex] }) => {
      writes += 1;
      const target = request.args[0];
      if (target.toLowerCase() === sell.toLowerCase()) {
        const decoded = decodeFunctionData({ abi: erc20Abi, data: request.args[2] });
        if (decoded.functionName !== "approve") throw new Error("Unexpected token write");
        const amount = decoded.args[1] as bigint;
        state.allowance = amount;
        return amount === 0n ? cleanupHash : approvalHash;
      }
      if (target.toLowerCase() === D.lifiDiamond.toLowerCase()) {
        if (options.swapWriteError) throw options.swapWriteError;
        state.sellBalance -= 1_000n;
        state.buyBalance += 950n;
        state.allowance = options.residualAllowance ?? 0n;
        return swapHash;
      }
      throw new Error("Unexpected write target");
    }),
  };
  const config = loadConfig({ STONK_MODE: "write", STONK_OWNER_PRIVATE_KEY: `0x${"44".repeat(32)}`, STONK_CONFIRMATIONS: "1" });
  const service = new StonkTradeService(adapter as never, config, ledger, new SerializedWriteCoordinator(), publicClient as never, walletClient as never, { address: owner } as never);
  return { service, ledger, statePath, state, config, account: { address: owner } as never, adapter, publicClient, walletClient, get writes() { return writes; } };
}

describe("StonkTradeService.execute adversarial matrix", () => {
  it("rejects a worse refreshed quote and confirms exact-approval cleanup", async () => {
    const h = harness({ initialQuote: { expiresAt: Date.now() + 5_000 }, refreshedQuote: { minimumOutputRaw: 899n } });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/worse than the authorized minimum/i);

    expect(h.adapter.getQuote).toHaveBeenCalledOnce();
    expect(h.state.allowance).toBe(0n);
    expect(h.ledger.getTrade(quoteId).status).toBe("failed");
    expect(h.ledger.getSteps(quoteId).map((step) => [step.step, step.status])).toEqual([["approval-exact", "confirmed"], ["approval-cleanup", "confirmed"]]);
  });

  it("rejects a changed refreshed route fingerprint before swap submission", async () => {
    const h = harness({ initialQuote: { expiresAt: Date.now() + 5_000 }, refreshedQuote: { routeFingerprint: "changed-route" } });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/changed the authorized route/i);

    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
    expect(h.state.allowance).toBe(0n);
    expect(h.ledger.getTrade(quoteId).status).toBe("failed");
  });

  it("reconciles a persisted approval receipt after restart without continuing execution", async () => {
    const h = harness({ approvalReceiptError: new Error("approval wait interrupted") });
    await expect(h.service.execute(quoteId)).rejects.toThrow(/approval wait interrupted/i);

    const restartedLedger = new SqliteTradeLedger(h.statePath);
    const restarted = new StonkTradeService(h.adapter as never, h.config, restartedLedger, new SerializedWriteCoordinator(), h.publicClient as never, h.walletClient as never, h.account);
    const status = await restarted.status(quoteId);

    expect(status.status).toBe("approval_reconciliation_required");
    expect(status.steps).toEqual([{ step: "approval-exact", transactionHash: approvalHash, status: "confirmed" }]);
    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(1);
  });

  it("reconciles a persisted submitted swap after restart without rebroadcast", async () => {
    const h = harness({ swapReceiptError: new Error("process stopped while waiting") });
    await expect(h.service.execute(quoteId)).rejects.toThrow(/stopped while waiting/i);

    const restartedLedger = new SqliteTradeLedger(h.statePath);
    const restarted = new StonkTradeService(h.adapter as never, h.config, restartedLedger, new SerializedWriteCoordinator(), h.publicClient as never, h.walletClient as never, h.account);
    const status = await restarted.status(swapHash);

    expect(status).toMatchObject({ id: quoteId, status: "confirmed", transactionHash: swapHash, receipt: { status: "success" } });
    await expect(restarted.execute(quoteId)).rejects.toThrow(/already been executed|already in progress/i);
    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
  });

  it("persists a swap hash and stays submitted when receipt confirmation is uncertain", async () => {
    const h = harness({ swapReceiptError: new Error("swap receipt timeout") });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/swap receipt timeout/i);

    expect(h.ledger.getTrade(quoteId)).toMatchObject({ status: "submitted", transactionHash: swapHash });
    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
    await expect(h.service.execute(quoteId)).rejects.toThrow(/already been executed|already in progress/i);
    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
  });

  it("records cleanup-required when zero-approval cleanup confirmation fails", async () => {
    const h = harness({ initialQuote: { expiresAt: Date.now() + 5_000 }, refreshedQuote: { minimumOutputRaw: 899n }, cleanupReceiptError: new Error("cleanup receipt timeout") });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/worse than the authorized minimum/i);

    expect(h.ledger.getTrade(quoteId).status).toBe("approval_cleanup_required");
    expect(h.ledger.getSteps(quoteId).at(-1)).toEqual({ step: "approval-cleanup", transactionHash: cleanupHash, status: "submitted" });
  });

  it("marks post-receipt RPC failure as verification_failed without rebroadcast", async () => {
    const h = harness({ postReceiptReadError: new Error("post-receipt RPC unavailable") });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/post-receipt RPC unavailable/i);

    expect(h.ledger.getTrade(quoteId)).toMatchObject({ status: "verification_failed", transactionHash: swapHash });
    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
  });

  it("marks a successful receipt with residual allowance as verification_failed", async () => {
    const h = harness({ residualAllowance: 1n });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/residual allowance/i);

    expect(h.ledger.getTrade(quoteId)).toMatchObject({ status: "verification_failed", transactionHash: swapHash });
    expect(h.state.allowance).toBe(1n);
  });

  it("preserves an uncertain approval receipt for reconciliation without cleanup", async () => {
    const h = harness({ approvalReceiptError: new Error("approval receipt timeout") });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/approval receipt timeout/i);

    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(1);
    expect(h.ledger.getTrade(quoteId).status).toBe("approval_confirmation_unknown");
    expect(h.ledger.getSteps(quoteId)).toEqual([{ step: "approval-exact", transactionHash: approvalHash, status: "submitted" }]);
  });

  it("preserves unknown swap submission state without racing an approval cleanup", async () => {
    const h = harness({ swapWriteError: new Error("RPC timeout after submission") });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/timeout after submission/i);

    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(2);
    expect(h.state.allowance).toBe(1_000n);
    expect(h.ledger.getTrade(quoteId).status).toBe("submission_unknown");
    expect(h.ledger.getSteps(quoteId).map((step) => step.step)).toEqual(["approval-exact"]);
  });

  it("rejects ownership changing after approval and never broadcasts the swap", async () => {
    const h = harness({ ownerAtResolve: (call) => call >= 3 ? otherOwner : owner });

    await expect(h.service.execute(quoteId)).rejects.toThrow(/current NFT owner/i);

    expect(h.walletClient.writeContract).toHaveBeenCalledTimes(1);
    expect(h.ledger.getTrade(quoteId).status).toBe("approval_cleanup_required");
    expect(h.ledger.getSteps(quoteId).map((step) => step.step)).toEqual(["approval-exact"]);
  });
});
