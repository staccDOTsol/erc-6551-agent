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

import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, keccak256 } from "viem";
import { Ccff00MintCapability } from "../../src/capabilities/ccff00/mint.js";
import { ccff00NftAbi } from "../../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";
import { SerializedWriteCoordinator } from "../../src/state/write-coordinator.js";

const PARENT = "0x2222222222222222222222222222222222222222" as const;

function harness(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    publicSaleOpen: true,
    publicMinted: 130n,
    PUBLIC_SUPPLY: 9750n,
    MINT_PRICE: 3_000_000_000_000_000n,
    MAX_PER_MINT: 3n,
    ...overrides,
  };
  const client = {
    getChainId: vi.fn().mockResolvedValue(D.chainId),
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => values[functionName]),
    simulateContract: vi.fn(async (request: unknown) => ({ request })),
    estimateContractGas: vi.fn().mockResolvedValue(110_684n),
    getTransactionCount: vi.fn().mockResolvedValue(7),
  };
  const records = new Map<string, any>();
  const store = {
    create: vi.fn((record: any) => records.set(record.id, record)),
    get: vi.fn((id: string) => {
      const found = records.get(id);
      if (!found) throw new Error("Operation not found.");
      return found;
    }),
    update: vi.fn((id: string, patch: any) => records.set(id, { ...records.get(id), ...patch })),
    transition: vi.fn((id: string, expected: string[], nextStatus: string, patch: any = {}) => {
      const current = records.get(id);
      if (!current || !expected.includes(current.status)) return false;
      records.set(id, { ...current, ...patch, status: nextStatus });
      return true;
    }),
    pruneExpired: vi.fn(() => 0),
    claim: vi.fn((id: string) => {
      const current = records.get(id);
      if (!current || current.status !== "simulated") return false;
      records.set(id, { ...current, status: "executing" });
      return true;
    }),
  };
  const capability = new Ccff00MintCapability({ publicClient: client as never, store: store as never, confirmations: 1 });
  return { capability, client, store, records };
}

describe("CCFF00 mint capability", () => {
  it("derives rules onchain and builds the exact payable mint transaction", async () => {
    const { capability, store } = harness();
    const prepared = await capability.prepare({ parentWallet: PARENT, quantity: 2n, submissionMode: "external-signature" });
    expect(prepared).toMatchObject({ parentWallet: PARENT, quantity: "2", pricePerToken: "3000000000000000", totalValue: "6000000000000000", status: "prepared" });
    expect(prepared.transaction).toMatchObject({ chainId: D.chainId, from: PARENT, to: D.nft, value: "6000000000000000" });
    expect(decodeFunctionData({ abi: ccff00NftAbi, data: prepared.transaction.calldata })).toEqual({ functionName: "mint", args: [2n] });
    expect(store.create).toHaveBeenCalledOnce();
  });

  it("requires the separate operation access token for private lifecycle calls", async () => {
    const { capability, records } = harness();
    const prepared = await capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    expect(prepared.operationAccessToken).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(records.get(prepared.operationId).operationAccessHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(records.get(prepared.operationId))).not.toContain(prepared.operationAccessToken);
    await expect(capability.simulate(prepared.operationId, "wrong-token")).rejects.toThrow(/operation access denied/i);
    await expect(capability.simulate(prepared.operationId, prepared.operationAccessToken)).resolves.toMatchObject({ status: "simulated" });
  });

  it("rejects a closed sale before persisting an operation", async () => {
    const { capability, store } = harness({ publicSaleOpen: false });
    await expect(capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" })).rejects.toThrow(/sale is not open/i);
    expect(store.create).not.toHaveBeenCalled();
  });

  it("rejects quantity outside the live contract limit or remaining supply", async () => {
    const aboveMax = harness();
    await expect(aboveMax.capability.prepare({ parentWallet: PARENT, quantity: 4n, submissionMode: "external-signature" })).rejects.toThrow(/quantity/i);
    const soldOut = harness({ publicMinted: 9749n });
    await expect(soldOut.capability.prepare({ parentWallet: PARENT, quantity: 2n, submissionMode: "external-signature" })).rejects.toThrow(/remaining.*supply/i);
  });

  it("simulates the persisted exact transaction and applies the existing gas policy", async () => {
    const { capability, client } = harness();
    const prepared = await capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    const simulated = await capability.simulate(prepared.operationId, prepared.operationAccessToken);
    expect(simulated).toMatchObject({ operationId: prepared.operationId, status: "simulated", estimatedGas: "110684", recommendedGas: "180000" });
    expect(client.simulateContract).toHaveBeenCalledOnce();
  });

  it("will not reopen an executing operation through simulation", async () => {
    const base = harness();
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    await base.capability.simulate(prepared.operationId, prepared.operationAccessToken);
    expect(base.store.claim(prepared.operationId)).toBe(true);
    await expect(base.capability.simulate(prepared.operationId, prepared.operationAccessToken)).rejects.toThrow(/current state/i);
    expect(base.records.get(prepared.operationId).status).toBe("executing");
  });

  it("rejects an external transaction mismatch before claiming the operation", async () => {
    const base = harness();
    const hash = `0x${"cd".repeat(32)}` as const;
    Object.assign(base.client, { getTransaction: vi.fn().mockResolvedValue({ from: PARENT, to: D.token, input: "0x1234", value: 0n }) });
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    await expect(base.capability.confirmExternal({ operationId: prepared.operationId, transactionHash: hash, operationAccessToken: prepared.operationAccessToken })).rejects.toThrow(/does not match/i);
    expect(base.store.claim).not.toHaveBeenCalled();
  });

  it("executes through the authorized EOA and verifies events, ownership, and canonical TBAs", async () => {
    const base = harness();
    const serialized = "0x1234" as const;
    const hash = keccak256(serialized);
    const tbas = ["0x4444444444444444444444444444444444444444", "0x5555555555555555555555555555555555555555"] as const;
    const logs: any[] = [{
      address: D.nft,
      topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "PublicMint", args: { minter: PARENT, firstTokenId: 131n } }),
      data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [2n, 6_000_000_000_000_000n]),
    }];
    for (let i = 0; i < 2; i += 1) {
      const tokenId = 131n + BigInt(i);
      logs.push({ address: D.nft, topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "Transfer", args: { from: "0x0000000000000000000000000000000000000000", to: PARENT, tokenId } }), data: "0x" });
      logs.push({ address: D.nft, topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "TokenBoundAccountFunded", args: { tokenId, account: tbas[i] } }), data: encodeAbiParameters([{ type: "uint256" }], [10_000n * 10n ** 18n]) });
    }
    base.client.readContract.mockImplementation(async ({ functionName }: any) => {
      if (functionName === "ownerOf") return PARENT;
      const values: Record<string, unknown> = { publicSaleOpen: true, publicMinted: 130n, PUBLIC_SUPPLY: 9750n, MINT_PRICE: 3_000_000_000_000_000n, MAX_PER_MINT: 3n };
      return values[functionName];
    });
    Object.assign(base.client, {
      prepareTransactionRequest: vi.fn(async (request: unknown) => request),
      sendRawTransaction: vi.fn().mockResolvedValue(hash),
      waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 999n, blockHash: `0x${"ef".repeat(32)}`, logs }),
    });
    const signTransaction = vi.fn().mockResolvedValue(serialized);
    const account = { address: PARENT, signTransaction };
    const capability = new Ccff00MintCapability({
      publicClient: base.client as never,
      store: base.store as never,
      confirmations: 1,
      mode: "write",
      account: account as never,
      coordinator: new SerializedWriteCoordinator(),
      resolveNeon: vi.fn(async (_client, tokenId) => ({ tokenId, owner: PARENT, canonicalTba: tbas[Number(tokenId - 131n)], nftTba: tbas[Number(tokenId - 131n)], registryTba: tbas[Number(tokenId - 131n)], deployed: false, codeBytes: 0, activationRequired: true })),
    });
    const prepared = await capability.prepare({ parentWallet: PARENT, quantity: 2n, submissionMode: "agent-controlled" });
    await capability.simulate(prepared.operationId, prepared.operationAccessToken);
    const result = await capability.execute(prepared.operationId, prepared.operationAccessToken);
    expect(result).toMatchObject({ status: "verified", parentWallet: PARENT, transactionHash: hash, tokenIds: ["131", "132"] });
    expect(result.neons).toEqual([
      expect.objectContaining({ tokenId: "131", canonicalTba: tbas[0], deployed: false, activationRequired: true }),
      expect.objectContaining({ tokenId: "132", canonicalTba: tbas[1], deployed: false, activationRequired: true }),
    ]);
    expect(signTransaction).toHaveBeenCalledOnce();
    expect((base.client as any).sendRawTransaction).toHaveBeenCalledWith({ serializedTransaction: serialized });
    expect((base.client as any).waitForTransactionReceipt).toHaveBeenCalledWith({ hash, confirmations: 1, timeout: 120_000 });
  });

  it("persists the deterministic signed hash before broadcast and preserves recoverable uncertainty", async () => {
    const base = harness();
    const serialized = "0x1234" as const;
    const hash = keccak256(serialized);
    const signTransaction = vi.fn().mockResolvedValue(serialized);
    Object.assign(base.client, {
      prepareTransactionRequest: vi.fn(async (request: unknown) => request),
      sendRawTransaction: vi.fn().mockRejectedValue(new Error("RPC timed out after accepting bytes")),
    });
    const capability = new Ccff00MintCapability({
      publicClient: base.client as never,
      store: base.store as never,
      confirmations: 3,
      mode: "write",
      account: { address: PARENT, signTransaction } as never,
      coordinator: new SerializedWriteCoordinator(),
    });
    const prepared = await capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    await capability.simulate(prepared.operationId, prepared.operationAccessToken);
    await expect(capability.execute(prepared.operationId, prepared.operationAccessToken)).rejects.toThrow(/timed out/i);
    expect(base.records.get(prepared.operationId)).toMatchObject({
      status: "submission_unknown",
      serializedTransaction: serialized,
      transactionHash: hash,
      nonce: "7",
    });
    vi.mocked((base.client as any).sendRawTransaction).mockResolvedValue(hash);
    Object.assign(base.client, { getTransactionReceipt: vi.fn().mockRejectedValue(new Error("receipt not found")) });
    const recovered = await capability.recover(prepared.operationId, prepared.operationAccessToken);
    expect(recovered.status).toBe("submitted");
    expect((base.client as any).sendRawTransaction).toHaveBeenLastCalledWith({ serializedTransaction: serialized });
  });

  it("does not finalize reconciliation before the configured confirmation count", async () => {
    const base = harness();
    const hash = `0x${"ab".repeat(32)}` as const;
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    base.store.update(prepared.operationId, { status: "submitted", transactionHash: hash });
    Object.assign(base.client, {
      getTransactionReceipt: vi.fn().mockResolvedValue({ status: "success", blockNumber: 100n, blockHash: `0x${"ef".repeat(32)}`, logs: [] }),
      getBlockNumber: vi.fn().mockResolvedValue(100n),
    });
    const capability = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 3 });
    const result = await capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(result.status).toBe("submitted");
  });

  it("recovers a crash after durable signing but before broadcast", async () => {
    const base = harness();
    const serialized = "0x1234" as const;
    const hash = keccak256(serialized);
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    base.store.update(prepared.operationId, { status: "signed", serializedTransaction: serialized, transactionHash: hash, nonce: "7" });
    Object.assign(base.client, {
      sendRawTransaction: vi.fn().mockResolvedValue(hash),
      getTransactionReceipt: vi.fn().mockRejectedValue(new Error("receipt not found")),
    });
    const writable = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 1, mode: "write" });
    const result = await writable.recover(prepared.operationId, prepared.operationAccessToken);
    expect(result.status).toBe("submitted");
    expect((base.client as any).sendRawTransaction).toHaveBeenCalledWith({ serializedTransaction: serialized });
  });

  it("uses an authoritative confirmed receipt when signed-transaction rebroadcast says already known", async () => {
    const base = harness();
    const serialized = "0x1234" as const;
    const hash = keccak256(serialized);
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    base.store.update(prepared.operationId, { status: "signed", serializedTransaction: serialized, transactionHash: hash, nonce: "7" });
    Object.assign(base.client, {
      sendRawTransaction: vi.fn().mockRejectedValue(new Error("already known")),
      getTransactionReceipt: vi.fn().mockResolvedValue({ status: "reverted", blockNumber: 100n, blockHash: `0x${"ef".repeat(32)}`, logs: [] }),
      getBlockNumber: vi.fn().mockResolvedValue(102n),
    });
    const writable = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 1, mode: "write" });
    const result = await writable.recover(prepared.operationId, prepared.operationAccessToken);
    expect(result.status).toBe("reverted");
  });

  it("never broadcasts or exposes serialized bytes from status in either runtime mode", async () => {
    const base = harness();
    const serialized = "0x1234" as const;
    const hash = keccak256(serialized);
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    base.store.update(prepared.operationId, { status: "signed", serializedTransaction: serialized, transactionHash: hash, nonce: "7" });
    const sendRawTransaction = vi.fn();
    Object.assign(base.client, { sendRawTransaction, getTransactionReceipt: vi.fn().mockRejectedValue(new Error("receipt not found")) });
    const readonly = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 1, mode: "readonly" });
    const writable = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 1, mode: "write" });
    const readonlyResult = await readonly.status(prepared.operationId, prepared.operationAccessToken);
    const writableResult = await writable.status(prepared.operationId, prepared.operationAccessToken);
    await expect(readonly.recover(prepared.operationId, prepared.operationAccessToken)).rejects.toThrow(/disabled in read-only mode/i);
    expect(sendRawTransaction).not.toHaveBeenCalled();
    expect(readonlyResult).not.toHaveProperty("serializedTransaction");
    expect(writableResult).not.toHaveProperty("serializedTransaction");
    expect(base.records.get(prepared.operationId).serializedTransaction).toBe(serialized);
  });

  it("refuses to broadcast persisted bytes whose deterministic hash no longer matches", async () => {
    const base = harness();
    const expectedHash = keccak256("0x1234");
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "agent-controlled" });
    base.store.update(prepared.operationId, { status: "signed", serializedTransaction: "0xabcd", transactionHash: expectedHash, nonce: "7" });
    const sendRawTransaction = vi.fn();
    Object.assign(base.client, { sendRawTransaction, getTransactionReceipt: vi.fn().mockRejectedValue(new Error("receipt not found")) });
    const writable = new Ccff00MintCapability({ publicClient: base.client as never, store: base.store as never, confirmations: 1, mode: "write" });
    const result = await writable.recover(prepared.operationId, prepared.operationAccessToken);
    expect(sendRawTransaction).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "reconciliation_required" });
    expect(result).not.toHaveProperty("serializedTransaction");
  });

  it("accepts a sufficiently confirmed canonical replacement receipt and clears stale verification", async () => {
    const base = harness();
    const hash = `0x${"ab".repeat(32)}` as const;
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    base.store.update(prepared.operationId, {
      status: "verified",
      transactionHash: hash,
      receiptBlockNumber: "90",
      receiptBlockHash: `0x${"11".repeat(32)}`,
      result: { tokenIds: ["stale"] },
    });
    Object.assign(base.client, {
      getTransactionReceipt: vi.fn().mockResolvedValue({ status: "reverted", blockNumber: 100n, blockHash: `0x${"22".repeat(32)}`, logs: [] }),
      getBlockNumber: vi.fn().mockResolvedValue(102n),
    });
    const result = await base.capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(result).toMatchObject({ status: "reverted", receiptBlockNumber: "100", receiptBlockHash: `0x${"22".repeat(32)}` });
    expect(result).not.toHaveProperty("result");
  });

  it("re-verifies a reverted receipt that disappears and returns successfully in a new canonical block", async () => {
    const base = harness();
    const hash = `0x${"ab".repeat(32)}` as const;
    const blockHash = `0x${"33".repeat(32)}` as const;
    const tba = "0x4444444444444444444444444444444444444444" as const;
    const tokenId = 131n;
    const logs: any[] = [
      {
        address: D.nft,
        topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "PublicMint", args: { minter: PARENT, firstTokenId: tokenId } }),
        data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [1n, 3_000_000_000_000_000n]),
      },
      { address: D.nft, topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "Transfer", args: { from: "0x0000000000000000000000000000000000000000", to: PARENT, tokenId } }), data: "0x" },
      { address: D.nft, topics: encodeEventTopics({ abi: ccff00NftAbi, eventName: "TokenBoundAccountFunded", args: { tokenId, account: tba } }), data: encodeAbiParameters([{ type: "uint256" }], [10_000n * 10n ** 18n]) },
    ];
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    base.store.update(prepared.operationId, { status: "reverted", transactionHash: hash, receiptBlockNumber: "90", receiptBlockHash: `0x${"11".repeat(32)}`, result: { tokenIds: ["stale"] } });
    Object.assign(base.client, {
      getTransactionReceipt: vi.fn()
        .mockRejectedValueOnce(new Error("receipt temporarily unavailable"))
        .mockResolvedValue({ status: "success", blockNumber: 100n, blockHash, logs }),
      getBlockNumber: vi.fn().mockResolvedValue(102n),
    });
    base.client.readContract.mockImplementation(async ({ functionName }: any) => {
      if (functionName === "ownerOf") return PARENT;
      const values: Record<string, unknown> = { publicSaleOpen: true, publicMinted: 130n, PUBLIC_SUPPLY: 9750n, MINT_PRICE: 3_000_000_000_000_000n, MAX_PER_MINT: 3n };
      return values[functionName];
    });
    const capability = new Ccff00MintCapability({
      publicClient: base.client as never,
      store: base.store as never,
      confirmations: 3,
      resolveNeon: vi.fn(async () => ({ tokenId, owner: PARENT, canonicalTba: tba, nftTba: tba, registryTba: tba, deployed: false, codeBytes: 0, activationRequired: true })),
    });
    const missing = await capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(missing.status).toBe("reconciliation_required");
    expect(missing).not.toHaveProperty("result");
    const recovered = await capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(recovered).toMatchObject({ status: "verified", receiptBlockNumber: "100", receiptBlockHash: blockHash, result: { tokenIds: ["131"] } });
  });

  it("reconciles a reverted receipt that disappears and returns reverted in a new canonical block", async () => {
    const base = harness();
    const hash = `0x${"ab".repeat(32)}` as const;
    const blockHash = `0x${"44".repeat(32)}` as const;
    const prepared = await base.capability.prepare({ parentWallet: PARENT, quantity: 1n, submissionMode: "external-signature" });
    base.store.update(prepared.operationId, { status: "reverted", transactionHash: hash, receiptBlockNumber: "90", receiptBlockHash: `0x${"11".repeat(32)}`, result: { tokenIds: ["stale"] } });
    Object.assign(base.client, {
      getTransactionReceipt: vi.fn()
        .mockRejectedValueOnce(new Error("receipt temporarily unavailable"))
        .mockResolvedValue({ status: "reverted", blockNumber: 100n, blockHash, logs: [] }),
      getBlockNumber: vi.fn().mockResolvedValue(102n),
    });
    const missing = await base.capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(missing.status).toBe("reconciliation_required");
    expect(missing).not.toHaveProperty("result");
    const recovered = await base.capability.status(prepared.operationId, prepared.operationAccessToken);
    expect(recovered).toMatchObject({ status: "reverted", receiptBlockNumber: "100", receiptBlockHash: blockHash });
    expect(recovered).not.toHaveProperty("result");
  });
});
