/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData } from "viem";
import { WalletCapability } from "../../src/capabilities/ccff00/wallet.js";
import { Ccff00WalletDriver } from "../../src/wallets/drivers/ccff00-erc6551.js";
import { ccff00AccountAbi } from "../../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";
import { openErc20Abi, openErc721Abi, openErc1155Abi, ROBINHOOD_WETH, wethAbi } from "../../src/adapters/ccff00/assets.js";

const OWNER = "0x1111111111111111111111111111111111111111";
const TBA = "0x2222222222222222222222222222222222222222";
const TOKEN = "0x3333333333333333333333333333333333333333";
const NFT = "0x4444444444444444444444444444444444444444";
const RECIPIENT = "0x5555555555555555555555555555555555555555";
const BLOCK_HASH = `0x${"ab".repeat(32)}` as const;

function harness(simulationError?: Error, discoveryFetcher?: typeof fetch) {
  const records = new Map<string, any>();
  const state = { allowance: 0n, transaction: undefined as any };
  const publicClient = {
    getChainId: vi.fn().mockResolvedValue(4663),
    getCode: vi.fn().mockResolvedValue("0x1234"),
    getBalance: vi.fn().mockResolvedValue(100_000n),
    getGasPrice: vi.fn().mockResolvedValue(1n),
    call: vi.fn().mockResolvedValue({ data: "0x" }),
    estimateGas: vi.fn().mockResolvedValue(21_000n),
    readContract: vi.fn(async ({ functionName, address, args }: any) => {
      if (functionName === "decimals") return 18;
      if (functionName === "symbol") return "OPEN";
      if (functionName === "name") return "Open";
      if (functionName === "balanceOf") return address.toLowerCase() === NFT.toLowerCase() && args?.length === 2 ? 5n : 10_000n;
      if (functionName === "ownerOf") return OWNER;
      if (functionName === "getTokenBoundAccount") return TBA;
      if (functionName === "allowance") return state.allowance;
      throw new Error(`unexpected ${functionName}`);
    }),
    simulateContract: vi.fn(async (request: any) => { if (simulationError) throw simulationError; return { request, result: "0x" }; }),
    estimateContractGas: vi.fn().mockResolvedValue(50_000n),
    getTransaction: vi.fn(async () => state.transaction),
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [] }),
    getTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, logs: [] }),
    getBlock: vi.fn().mockResolvedValue({ number: 10n, hash: BLOCK_HASH }),
  };
  const squareDriver = new Ccff00WalletDriver(publicClient as never, async () => ({ tokenId: 9751n, owner: OWNER, canonicalTba: TBA, nftTba: TBA, registryTba: TBA, deployed: true, codeBytes: 173, activationRequired: false }));
  const adapter = {
    id: "ccff00",
    client: publicClient,
    walletDriver: squareDriver,
    resolveTradeWallet: vi.fn(async (_tokenId: bigint, walletType: string) => ({ tokenId: 9751n, walletType, controller: OWNER, walletAddress: walletType === "eoa" ? OWNER : TBA, canonicalTba: TBA, deployed: true })),
    assertTradeWalletEligible: vi.fn().mockResolvedValue(undefined),
  };
  const store = {
    create: vi.fn((record: any) => records.set(record.id, record)),
    get: vi.fn((id: string) => { const r = [...records.values()].find((x) => x.id === id || x.transactionHash === id); if (!r) throw new Error("Wallet operation not found."); return r; }),
    transition: vi.fn((id: string, expected: string[], status: string, patch: any = {}, notExpiredAt?: number) => { const r = records.get(id); if (!r || !expected.includes(r.status) || (notExpiredAt !== undefined && r.expiresAt < notExpiredAt)) return false; records.set(id, { ...r, ...patch, status }); return true; }),
  };
  const capability = new WalletCapability({ publicClient: publicClient as never, adapter: adapter as never, store: store as never, confirmations: 1, fetcher: discoveryFetcher });
  return { capability, publicClient, adapter, store, records, state };
}

describe("open CCFF00 wallet execution capability", () => {
  it("keeps explicit ERC-20/ERC-721/ERC-1155 reads and sends available when discovery is offline", async () => {
    const offline = vi.fn(async () => { throw new Error("Blockscout offline"); }) as never;
    const h = harness(undefined, offline);
    await expect(h.capability.discoverTokens({ ccff00TokenId: "9751", walletType: "eoa" })).rejects.toThrow(/offline/i);
    await expect(h.capability.getToken({ ccff00TokenId: "9751", walletType: "eoa", tokenAddress: TOKEN })).resolves.toMatchObject({ asset: { address: TOKEN, balanceRaw: "10000" } });
    await expect(h.capability.getNft({ ccff00TokenId: "9751", walletType: "eoa", standard: "ERC-721", collection: NFT, assetTokenId: "9" })).resolves.toMatchObject({ asset: { owned: true } });
    await expect(h.capability.getNft({ ccff00TokenId: "9751", walletType: "eoa", standard: "ERC-1155", collection: NFT, assetTokenId: "9" })).resolves.toMatchObject({ asset: { owned: true } });
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "1", recipient: RECIPIENT })).resolves.toMatchObject({ status: "prepared" });
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-721", contract: NFT, assetTokenId: "9", recipient: RECIPIENT })).resolves.toMatchObject({ status: "prepared" });
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-1155", contract: NFT, assetTokenId: "9", amountRaw: "1", recipient: RECIPIENT })).resolves.toMatchObject({ status: "prepared" });
    expect(offline).toHaveBeenCalledOnce();
  });
  it("prepares a parent ERC-20 send as a direct caller-signed transaction", async () => {
    const { capability } = harness();
    const result = await capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    expect(result.transaction).toMatchObject({ chainId: 4663, from: OWNER, to: TOKEN, value: "0" });
    expect(decodeFunctionData({ abi: openErc20Abi, data: result.transaction.calldata })).toEqual({ functionName: "transfer", args: [RECIPIENT, 100n] });
  });

  it("prepares a Square ERC-20 send through canonical execute", async () => {
    const { capability } = harness();
    const result = await capability.prepare({ ccff00TokenId: "9751", walletType: "ccff00-erc6551", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    expect(result.transaction).toMatchObject({ from: OWNER, to: TBA, value: "0" });
    const outer = decodeFunctionData({ abi: ccff00AccountAbi, data: result.transaction.calldata });
    expect(outer.args?.[0]).toBe(TOKEN);
    expect(decodeFunctionData({ abi: openErc20Abi, data: outer.args?.[2] as `0x${string}` })).toEqual({ functionName: "transfer", args: [RECIPIENT, 100n] });
  });

  it("preserves parent versus Square native ETH value semantics", async () => {
    const parent = await harness().capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "native", amountRaw: "100", recipient: RECIPIENT });
    expect(parent.transaction).toMatchObject({ from: OWNER, to: RECIPIENT, value: "100", calldata: "0x" });
    const square = await harness().capability.prepare({ ccff00TokenId: "9751", walletType: "ccff00-erc6551", action: "transfer", standard: "native", amountRaw: "100", recipient: RECIPIENT });
    expect(square.transaction).toMatchObject({ from: OWNER, to: TBA, value: "0" });
    expect(square).toMatchObject({ paymentSource: TBA, gasPayer: OWNER });
    expect(decodeFunctionData({ abi: ccff00AccountAbi, data: square.transaction.calldata }).args).toEqual([RECIPIENT, 100n, "0x", 0]);
  });

  it("requires parent native balance to cover payment plus estimated gas", async () => {
    const h = harness();
    h.publicClient.getBalance.mockResolvedValue(100n);
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "native", amountRaw: "100", recipient: RECIPIENT })).rejects.toThrow(/gas payer balance/i);
  });

  it("wraps and unwraps only canonical WETH with correct inner and outer value", async () => {
    const parentWrap = await harness().capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "wrap", amountRaw: "100" });
    expect(parentWrap.transaction).toMatchObject({ to: ROBINHOOD_WETH, value: "100" });
    expect(decodeFunctionData({ abi: wethAbi, data: parentWrap.transaction.calldata }).functionName).toBe("deposit");
    const squareWrap = await harness().capability.prepare({ ccff00TokenId: "9751", walletType: "ccff00-erc6551", action: "wrap", amountRaw: "100" });
    const outer = decodeFunctionData({ abi: ccff00AccountAbi, data: squareWrap.transaction.calldata });
    expect(squareWrap.transaction.value).toBe("0");
    expect(outer.args?.slice(0, 2)).toEqual([ROBINHOOD_WETH, 100n]);
    const unwrap = await harness().capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "unwrap", amountRaw: "100" });
    expect(decodeFunctionData({ abi: wethAbi, data: unwrap.transaction.calldata })).toEqual({ functionName: "withdraw", args: [100n] });
  });

  it.each(["ERC-721", "ERC-1155"] as const)("prepares parent and Square %s transfers from direct ownership reads", async (standard) => {
    const input: any = { ccff00TokenId: "9751", action: "transfer", standard, contract: NFT, assetTokenId: "9", amountRaw: standard === "ERC-1155" ? "2" : undefined, recipient: RECIPIENT };
    const parent = await harness().capability.prepare({ ...input, walletType: "eoa" });
    const parentDecoded = decodeFunctionData({ abi: standard === "ERC-721" ? openErc721Abi : openErc1155Abi, data: parent.transaction.calldata });
    expect(parentDecoded.functionName).toBe("safeTransferFrom");
    const squareHarness = harness();
    const originalRead = squareHarness.publicClient.readContract.getMockImplementation()!;
    (squareHarness.publicClient.readContract as any).mockImplementation(async (request: any) => request.functionName === "ownerOf" ? TBA : originalRead(request));
    const square = await squareHarness.capability.prepare({ ...input, walletType: "ccff00-erc6551" });
    const outer = decodeFunctionData({ abi: ccff00AccountAbi, data: square.transaction.calldata });
    expect(outer.args?.[0]).toBe(NFT);
  });

  it("treats metadata as non-authoritative during NFT transfer", async () => {
    const h = harness();
    h.publicClient.readContract.mockImplementation(async ({ functionName }: any) => {
      if (functionName === "ownerOf") return OWNER;
      if (functionName === "tokenURI") throw new Error("malicious metadata");
      throw new Error(`unexpected ${functionName}`);
    });
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-721", contract: NFT, assetTokenId: "9", recipient: RECIPIENT })).resolves.toMatchObject({ status: "prepared" });
  });

  it("requires explicit acknowledgement before transferring the controlling Square", async () => {
    const h = harness();
    const input = { ccff00TokenId: "9751", walletType: "eoa" as const, action: "transfer" as const, standard: "ERC-721" as const, contract: D.nft, assetTokenId: "9751", recipient: RECIPIENT };
    await expect(h.capability.prepare(input)).rejects.toThrow(/explicit acknowledgement/i);
    await expect(h.capability.prepare({ ...input, acknowledgeControlTransfer: true })).rejects.toThrow(/disabled|atomically/i);
    await expect(h.capability.prepare({ ...input, recipient: TBA, acknowledgeControlTransfer: true })).rejects.toThrow(/disabled|atomically/i);
  });

  it("rejects CCFF00 Square transfers even when a counterfactual recipient TBA has no code yet", async () => {
    const h = harness();
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-721", contract: D.nft, assetTokenId: "9751", recipient: RECIPIENT, acknowledgeControlTransfer: true })).rejects.toThrow(/disabled|atomically/i);
  });

  it("rejects receiver incompatibility during full simulation without persisting", async () => {
    const h = harness(new Error("ERC721InvalidReceiver"));
    const originalRead = h.publicClient.readContract.getMockImplementation()!;
    (h.publicClient.readContract as any).mockImplementation(async (request: any) => request.functionName === "ownerOf" ? TBA : originalRead(request));
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "ccff00-erc6551", action: "transfer", standard: "ERC-721", contract: NFT, assetTokenId: "9", recipient: RECIPIENT })).rejects.toThrow(/simulation/i);
    expect(h.store.create).not.toHaveBeenCalled();
  });

  it("rejects an ERC-20 transfer simulation that returns false", async () => {
    const h = harness();
    (h.publicClient.simulateContract as any).mockResolvedValue({ request: {}, result: false });
    await expect(h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT })).rejects.toThrow(/false|return/i);
    expect(h.store.create).not.toHaveBeenCalled();
  });

  it("expires an unsubmitted prepared operation before transaction lookup or hash binding", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    const record = h.records.get(prepared.operationId);
    h.records.set(prepared.operationId, { ...record, expiresAt: Date.now() - 1 });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).rejects.toThrow(/expired/i);
    expect(h.publicClient.getTransaction).not.toHaveBeenCalled();
    expect(h.records.get(prepared.operationId).status).toBe("expired");
    await expect(h.capability.status(prepared.operationId, prepared.operationAccessToken)).resolves.toMatchObject({ status: "expired" });
  });

  it("cannot bind a prepared operation that expires during transaction lookup", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    const record = h.records.get(prepared.operationId);
    let now = record.expiresAt - 1;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 0n };
    h.publicClient.getTransaction.mockImplementation(async () => { now = record.expiresAt + 1; return h.state.transaction; });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).rejects.toThrow(/expired|state changed/i);
    expect(h.records.get(prepared.operationId).transactionHash).toBeUndefined();
    clock.mockRestore();
  });

  it("redacts provider credentials before persisted status errors are returned", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 0n };
    h.publicClient.waitForTransactionReceipt.mockRejectedValue(new Error("RPC https://rpc.example/?key=super-secret failed Bearer abc.def"));
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).rejects.toThrow();
    const status = await h.capability.status(prepared.operationId, prepared.operationAccessToken) as any;
    expect(status.error).not.toContain("super-secret");
    expect(status.error).not.toContain("abc.def");
    expect(status.error).toContain("REDACTED");
  });

  it("moves a non-canonical receipt into reconciliation-required", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 0n };
    h.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: `0x${"cd".repeat(32)}`, gasUsed: 0n, effectiveGasPrice: 0n, logs: [] });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).rejects.toThrow(/canonical/i);
    expect(h.records.get(prepared.operationId).status).toBe("reconciliation_required");
  });

  it("reconciles a confirmation-unknown operation without rebinding or repeating the action", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    const hash = `0x${"11".repeat(32)}` as const;
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 0n };
    h.publicClient.waitForTransactionReceipt.mockRejectedValueOnce(new Error("timeout"));
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: hash })).rejects.toThrow(/timeout/i);
    expect(h.records.get(prepared.operationId)).toMatchObject({ status: "confirmation_unknown", transactionHash: hash });
    h.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "success", blockNumber: 10n, blockHash: BLOCK_HASH, gasUsed: 0n, effectiveGasPrice: 0n, logs: [] });
    const originalRead = h.publicClient.readContract.getMockImplementation()!;
    (h.publicClient.readContract as any).mockImplementation(async (request: any) => {
      if (request.functionName === "balanceOf" && request.args?.[0] === RECIPIENT) return 10_100n;
      if (request.functionName === "balanceOf" && request.args?.[0] === OWNER) return 9_900n;
      return originalRead(request);
    });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: hash })).resolves.toMatchObject({ status: "verified" });
  });

  it("verifies both native and WETH receipt-block deltas for a parent wrap", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "wrap", amountRaw: "100" });
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 100n };
    h.publicClient.getBalance.mockImplementation(async (request: any) => request.blockNumber === 10n ? 99_900n : 100_000n);
    const originalRead = h.publicClient.readContract.getMockImplementation()!;
    (h.publicClient.readContract as any).mockImplementation(async (request: any) => request.functionName === "balanceOf" && request.blockNumber === 10n ? 10_100n : originalRead(request));
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: `0x${"11".repeat(32)}` })).resolves.toMatchObject({ status: "verified", action: "wrap" });
  });

  it("isolates confirmation and verifies the exact prepared ERC-20 transaction", async () => {
    const h = harness();
    const prepared = await h.capability.prepare({ ccff00TokenId: "9751", walletType: "eoa", action: "transfer", standard: "ERC-20", contract: TOKEN, amountRaw: "100", recipient: RECIPIENT });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: "wrong", transactionHash: `0x${"11".repeat(32)}` })).rejects.toThrow(/access denied/i);
    h.state.transaction = { from: prepared.transaction.from, to: prepared.transaction.to, input: prepared.transaction.calldata, value: 0n };
    const originalRead = h.publicClient.readContract.getMockImplementation()!;
    (h.publicClient.readContract as any).mockImplementation(async (request: any) => {
      if (request.functionName === "balanceOf" && request.args?.[0] === RECIPIENT) return 10_100n;
      if (request.functionName === "balanceOf" && request.args?.[0] === OWNER) return 9_900n;
      return originalRead(request);
    });
    const hash = `0x${"11".repeat(32)}` as const;
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: hash })).resolves.toMatchObject({ status: "verified", standard: "ERC-20" });
    await expect(h.capability.confirm({ operationId: prepared.operationId, operationAccessToken: prepared.operationAccessToken, transactionHash: hash })).resolves.toMatchObject({ status: "verified", standard: "ERC-20" });
  });
});
