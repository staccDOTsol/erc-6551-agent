/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, keccak256 } from "viem";
import { ThirdPartyMintCapability, thirdPartyMintAbi } from "../../src/capabilities/nft/mint.js";
import { MintProfileRegistry } from "../../src/integrations/mint/registry.js";
import type { MintProfile } from "../../src/integrations/mint/types.js";
import { Ccff00WalletDriver } from "../../src/wallets/drivers/ccff00-erc6551.js";
import { ccff00AccountAbi } from "../../src/adapters/ccff00/abis.js";

const OWNER = "0x1111111111111111111111111111111111111111";
const TBA = "0x2222222222222222222222222222222222222222";
const COLLECTION = "0x3333333333333333333333333333333333333333";
const TARGET = "0x4444444444444444444444444444444444444444";
const CODE = "0x6001600055" as const;
const CODE_HASH = keccak256(CODE);
const BLOCK_HASH = `0x${"ab".repeat(32)}` as const;
const TX_HASH = `0x${"11".repeat(32)}` as const;

function profile(overrides: Partial<MintProfile> = {}): MintProfile {
  return { id: "mock-public", version: 1, chainId: 4663, collection: COLLECTION, collectionImplementationHash: CODE_HASH, mintTarget: TARGET, deploymentKind: "immutable-runtime", standard: "ERC-721", implementationHash: CODE_HASH, immutableImplementation: true, onchainRulesEnforced: true, enforcedRules: ["price", "phase", "quantity", "wallet-limit", "eligibility", "recipient"], profile: "public-payable", method: "publicMint", unitPriceRaw: "100", maxPerTransaction: "2", maxPerWallet: "3", startTime: 1, endTime: 4_000_000_000, recipientPolicy: "execution-wallet", automationAllowed: true, ...overrides };
}

function harness(p: MintProfile = profile()) {
  const records = new Map<string, any>();
  const state = { transaction: undefined as any, recipientBalance: 0n, ownerByToken: new Map<bigint,string>() };
  const publicClient = {
    getChainId: vi.fn().mockResolvedValue(4663), getCode: vi.fn().mockResolvedValue(CODE), getBalance: vi.fn().mockResolvedValue(1_000_000n), getGasPrice: vi.fn().mockResolvedValue(1n),
    getStorageAt: vi.fn().mockResolvedValue("0x"),
    call: vi.fn().mockResolvedValue({ data: "0x" }), estimateGas: vi.fn().mockResolvedValue(100_000n),
    simulateContract: vi.fn(async (request: any) => ({ request, result: undefined })), estimateContractGas: vi.fn().mockResolvedValue(100_000n),
    readContract: vi.fn(async ({ functionName, args }: any) => {
      if (functionName === "minted" || functionName === "mintedByHolder") return 0n;
      if (functionName === "remainingSupply") return 100n;
      if (functionName === "salePhase") return 1n;
      if (functionName === "queueEligible") return true;
      if (functionName === "balanceOf") return state.recipientBalance;
      if (functionName === "ownerOf") return state.ownerByToken.get(args[0]) ?? OWNER;
      throw new Error(`unexpected ${functionName}`);
    }),
    getTransaction: vi.fn(async () => state.transaction),
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [] }),
    getTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, logs: [] }), getBlock: vi.fn().mockResolvedValue({ hash: BLOCK_HASH, number: 10n, timestamp: 1_800_000_000n }),
  };
  const squareDriver = new Ccff00WalletDriver(publicClient as never, async () => ({ tokenId: 9751n, owner: OWNER, canonicalTba: TBA, nftTba: TBA, registryTba: TBA, deployed: true, codeBytes: 100, activationRequired: false }));
  const adapter = { walletDriver: squareDriver, resolveTradeWallet: vi.fn(async (_id: bigint, walletType: string) => ({ owner: OWNER, controller: OWNER, walletAddress: walletType === "eoa" ? OWNER : TBA, canonicalTba: TBA, deployed: true })), assertTradeWalletEligible: vi.fn() };
  const store = {
    create: vi.fn((r: any) => records.set(r.id, r)), get: vi.fn((id: string) => { const r=[...records.values()].find(x=>x.id===id||x.transactionHash===id); if(!r) throw new Error("Mint operation not found."); return r; }),
    transition: vi.fn((id: string, expected: string[], status: string, patch: any = {}, notExpiredAt?: number) => { const r=records.get(id); if(!r||!expected.includes(r.status)||(notExpiredAt!==undefined&&r.expiresAt<notExpiredAt)) return false; records.set(id,{...r,...patch,status}); return true; }),
  };
  const capability = new ThirdPartyMintCapability({ publicClient: publicClient as never, adapter: adapter as never, registry: new MintProfileRegistry([p]), store: store as never, confirmations: 1, now: () => 1_800_000_000 });
  return { capability, publicClient, adapter, store, records, state };
}

const request = { profileId: "mock-public", chainId: 4663 as const, collection: COLLECTION, mintTarget: TARGET, ccff00TokenId: "9751", walletType: "eoa" as const, quantity: "1", recipient: OWNER, phase: "public", paymentRaw: "100" };

describe("third-party caller-signed mint capability", () => {
  it("prepares an explicit registered mint without Blockscout or any indexer", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("indexers offline"));
    await expect(harness().capability.prepare(request)).resolves.toMatchObject({ status: "prepared" });
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });

  it("prepares public payable parent mint with exact target, price, recipient, and expiry", async () => {
    const result = await harness().capability.prepare(request);
    expect(result).toMatchObject({ status: "prepared", walletType: "eoa", executionAddress: OWNER, paymentSource: OWNER, gasPayer: OWNER });
    expect(result.transaction).toMatchObject({ from: OWNER, to: TARGET, value: "100" });
    expect(decodeFunctionData({ abi: thirdPartyMintAbi, data: result.transaction.calldata })).toEqual({ functionName: "publicMint", args: [OWNER, 1n] });
  });

  it("prepares a qualifying Square mint through canonical execute without borrowing parent eligibility", async () => {
    const result = await harness().capability.prepare({ ...request, walletType: "ccff00-erc6551", recipient: TBA });
    expect(result).toMatchObject({ executionAddress: TBA, paymentSource: TBA, gasPayer: OWNER });
    expect(result.transaction).toMatchObject({ from: OWNER, to: TBA, value: "0" });
    const outer = decodeFunctionData({ abi: ccff00AccountAbi, data: result.transaction.calldata });
    expect(outer.args?.slice(0, 2)).toEqual([TARGET, 100n]);
  });

  it("rejects changed mint implementation hash before preparing", async () => {
    const h = harness(); h.publicClient.getCode.mockResolvedValue("0x6002");
    await expect(h.capability.prepare(request)).rejects.toThrow(/implementation|profile|runtime hash/i);
    expect(h.store.create).not.toHaveBeenCalled();
  });

  it("rejects proxy-like mint targets and collections", async () => {
    const h = harness();
    h.publicClient.getStorageAt.mockResolvedValue(`0x${"00".repeat(31)}01`);
    await expect(h.capability.prepare(request)).rejects.toThrow(/proxy|beacon/i);
    expect(h.store.create).not.toHaveBeenCalled();
  });

  it("persists postcondition failures and permits same-hash verification retry", async () => {
    const h = harness(); const prepared = await h.capability.prepare(request);
    h.state.transaction = { from: OWNER, to: TARGET, input: prepared.transaction.calldata, value: 100n };
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).rejects.toThrow(/verification failed/i);
    expect(h.records.get(prepared.operationId).status).toBe("verification_failed");
    const topics = encodeEventTopics({ abi: thirdPartyMintAbi, eventName: "Transfer", args: { from: "0x0000000000000000000000000000000000000000", to: OWNER, tokenId: 8n } });
    h.state.recipientBalance = 1n; h.state.ownerByToken.set(8n, OWNER);
    h.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [{ address: COLLECTION, topics, data: "0x" }] });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).resolves.toMatchObject({ status: "verified" });
  });

  it("reconciles timeout, rejects hash substitution, and verifies exact ERC-721 ownership/events", async () => {
    const h = harness();
    const prepared = await h.capability.prepare(request);
    h.state.transaction = { from: OWNER, to: TARGET, input: prepared.transaction.calldata, value: 100n };
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: "wrong-token", transactionHash: TX_HASH })).rejects.toThrow(/access denied/i);
    h.publicClient.waitForTransactionReceipt.mockRejectedValueOnce(new Error("timeout"));
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).rejects.toThrow(/timeout/i);
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"22".repeat(32)}` })).rejects.toThrow(/another transaction/i);
    const topics = encodeEventTopics({ abi: thirdPartyMintAbi, eventName: "Transfer", args: { from: "0x0000000000000000000000000000000000000000", to: OWNER, tokenId: 7n } });
    h.state.recipientBalance = 1n; h.state.ownerByToken.set(7n, OWNER);
    h.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [{ address: COLLECTION, topics, data: "0x" }] });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).resolves.toMatchObject({ status: "verified", mintedTokenIds: ["7"] });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).resolves.toMatchObject({ status: "verified" });
  });

  it("cannot bind a mint that expires during transaction lookup", async () => {
    const h = harness(); const prepared = await h.capability.prepare(request); const record = h.records.get(prepared.operationId);
    let now = record.expiresAt - 1; const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    h.state.transaction = { from: OWNER, to: TARGET, input: prepared.transaction.calldata, value: 100n };
    h.publicClient.getTransaction.mockImplementation(async () => { now = record.expiresAt + 1; return h.state.transaction; });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).rejects.toThrow(/expired|claimed/i);
    expect(h.records.get(prepared.operationId).transactionHash).toBeUndefined(); clock.mockRestore();
  });

  it("verifies resulting ERC-1155 balance", async () => {
    const p = profile({ id: "mock-1155", standard: "ERC-1155", erc1155TokenId: "9", erc1155EventMode: "single" });
    const h = harness(p);
    const prepared = await h.capability.prepare({ ...request, profileId: p.id });
    h.state.transaction = { from: OWNER, to: TARGET, input: prepared.transaction.calldata, value: 100n };
    h.state.recipientBalance = 1n;
    const topics = encodeEventTopics({ abi: thirdPartyMintAbi, eventName: "TransferSingle", args: { operator: OWNER, from: "0x0000000000000000000000000000000000000000", to: OWNER } });
    h.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [{ address: COLLECTION, topics, data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [9n, 1n]) }] });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: TX_HASH })).resolves.toMatchObject({ status: "verified", mintedQuantity: "1", assetTokenId: "9" });
  });
});
