/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { decodeEventLog, encodeFunctionData, getAddress, keccak256, zeroAddress, type Address, type Hash, type Hex, type PublicClient } from "viem";
import type { Ccff00Adapter } from "../../adapters/ccff00/adapter.js";
import { CCFF00_DEPLOYMENT as D } from "../../adapters/ccff00/deployment.js";
import { WalletExecutionPipeline } from "../../execution/pipeline.js";
import { redactText } from "../../lib/redact.js";
import { createOperationAccess, verifyOperationAccess } from "../../security/operation-access.js";
import type { MintProfileRegistry } from "../../integrations/mint/registry.js";
import { validateMintRules } from "../../integrations/mint/rules.js";
import type { MintAuthorization, MintProfile } from "../../integrations/mint/types.js";
import { EoaWalletDriver } from "../../wallets/drivers/eoa.js";
import type { ControllerContext, WalletDriver, WalletType } from "../../wallets/types.js";

export const thirdPartyMintAbi = [
  { type: "function", name: "publicMint", inputs: [{ type: "address", name: "recipient" }, { type: "uint256", name: "quantity" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "allowlistMint", inputs: [{ type: "address", name: "recipient" }, { type: "uint256", name: "quantity" }, { type: "uint256", name: "allocation" }, { type: "bytes32[]", name: "proof" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "authorizedMint", inputs: [{ type: "address", name: "recipient" }, { type: "uint256", name: "quantity" }, { type: "uint256", name: "allocation" }, { type: "uint64", name: "deadline" }, { type: "bytes32", name: "nonce" }, { type: "bytes", name: "signature" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "queueMint", inputs: [{ type: "address", name: "recipient" }, { type: "uint256", name: "quantity" }, { type: "bytes32", name: "ticket" }], outputs: [], stateMutability: "payable" },
  { type: "event", name: "Transfer", inputs: [{ indexed: true, name: "from", type: "address" }, { indexed: true, name: "to", type: "address" }, { indexed: true, name: "tokenId", type: "uint256" }] },
  { type: "event", name: "TransferSingle", inputs: [{ indexed: true, name: "operator", type: "address" }, { indexed: true, name: "from", type: "address" }, { indexed: true, name: "to", type: "address" }, { indexed: false, name: "id", type: "uint256" }, { indexed: false, name: "value", type: "uint256" }] },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "ownerOf", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
] as const;
const erc1155BalanceAbi = [{ type: "function", name: "balanceOf", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }], stateMutability: "view" }] as const;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const digits = (value: string, label: string) => { if (!/^[1-9]\d*$/.test(value)) throw new Error(`${label} must be a positive digits-only string.`); return BigInt(value); };
const publicError = (error: unknown, fallback: string) => redactText(error instanceof Error ? error.message : fallback);
const PROXY_SLOTS = [
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
] as const;

export interface ThirdPartyMintInput {
  profileId: string; chainId: 4663; collection: string; mintTarget: string; ccff00TokenId: string; walletType: WalletType;
  quantity: string; recipient: string; phase: string; paymentRaw: string; allocation?: string; proof?: readonly Hex[];
  authorization?: MintAuthorization; queueTicket?: Hex;
}
export interface ThirdPartyMintRecord {
  id: string; status: string; expiresAt: number; operationAccessHash: string; profileId: string; profileVersion: number; profile: MintProfile; snapshotBlockNumber: string; snapshotBlockHash: Hex;
  ccff00TokenId: string; walletType: WalletType; controller: Address; executionAddress: Address; recipient: Address;
  quantity: string; paymentRaw: string; recipientBefore: string; from: Address; to: Address; value: string; calldata: Hex; estimatedGas: string;
  transactionHash?: Hash; receiptBlockNumber?: string; receiptBlockHash?: Hash; result?: Record<string, unknown>; error?: string;
}
export interface ThirdPartyMintStore {
  create(record: ThirdPartyMintRecord): void;
  get(idOrHash: string): ThirdPartyMintRecord;
  transition(id: string, expected: string[], status: string, patch?: Partial<ThirdPartyMintRecord>, notExpiredAt?: number): boolean;
}

export class ThirdPartyMintCapability {
  private readonly eoa: EoaWalletDriver;
  private readonly pipeline: WalletExecutionPipeline;
  constructor(readonly deps: { publicClient: PublicClient; adapter: Ccff00Adapter; registry: MintProfileRegistry; store: ThirdPartyMintStore; confirmations: number; now?: () => number }) {
    this.eoa = new EoaWalletDriver(deps.publicClient); this.pipeline = new WalletExecutionPipeline(deps.publicClient);
  }
  private now() { return this.deps.now?.() ?? Math.floor(Date.now() / 1000); }
  private async assertImmutableRuntime(address: Address, expectedHash: Hex, blockNumber?: bigint) {
    const code = await this.deps.publicClient.getCode({ address, ...(blockNumber === undefined ? {} : { blockNumber }) });
    if (!code || code === "0x" || keccak256(code) !== expectedHash) throw new Error("Mint profile runtime hash changed.");
    if (code.slice(2).toLowerCase().includes("f4")) throw new Error("Proxy/delegatecall mint profiles are unsupported.");
    for (const slot of PROXY_SLOTS) {
      const value = await this.deps.publicClient.getStorageAt({ address, slot, ...(blockNumber === undefined ? {} : { blockNumber }) });
      if (value && !/^0x0*$/.test(value)) throw new Error("Proxy implementation/beacon storage is unsupported.");
    }
  }
  private async selected(tokenId: bigint, walletType: WalletType) {
    const summary = await this.deps.adapter.resolveTradeWallet(tokenId, walletType);
    const controller: ControllerContext = { address: summary.controller, mode: "external-signature" };
    const driver: WalletDriver = walletType === "eoa" ? this.eoa : this.deps.adapter.walletDriver;
    const reference = walletType === "eoa" ? { type: "eoa" as const, chainId: D.chainId, address: summary.walletAddress } : { type: "ccff00-erc6551" as const, chainId: D.chainId, tokenId };
    const wallet = await driver.resolve(reference, controller); await driver.verifyAuthorization(wallet, controller);
    await this.deps.adapter.assertTradeWalletEligible({ tokenId, walletType, controller: wallet.controller, walletAddress: wallet.address });
    if (!same(wallet.address, summary.walletAddress)) throw new Error("Selected mint wallet changed during validation.");
    if (walletType === "ccff00-erc6551" && !summary.deployed) throw new Error("Square wallet must be activated before minting.");
    return { summary, controller, driver, wallet };
  }
  private calldata(profile: MintProfile, recipient: Address, quantity: bigint, input: ThirdPartyMintInput): Hex {
    if (profile.profile === "gtd-fcfs" && input.phase === "fcfs") return encodeFunctionData({ abi: thirdPartyMintAbi, functionName: "publicMint", args: [recipient, quantity] });
    if (profile.method === "publicMint") return encodeFunctionData({ abi: thirdPartyMintAbi, functionName: "publicMint", args: [recipient, quantity] });
    if (profile.method === "allowlistMint") return encodeFunctionData({ abi: thirdPartyMintAbi, functionName: "allowlistMint", args: [recipient, quantity, digits(input.allocation ?? "", "Allocation"), [...(input.proof ?? [])]] });
    if (profile.method === "queueMint") {
      if (!input.queueTicket) throw new Error("Queue ticket is required.");
      return encodeFunctionData({ abi: thirdPartyMintAbi, functionName: "queueMint", args: [recipient, quantity, input.queueTicket] });
    }
    if (!input.authorization) throw new Error("Signed authorization is required.");
    return encodeFunctionData({ abi: thirdPartyMintAbi, functionName: "authorizedMint", args: [recipient, quantity, digits(input.allocation ?? "", "Allocation"), BigInt(input.authorization.deadline), input.authorization.nonce, input.authorization.signature] });
  }
  private async balance(profile: MintProfile, recipient: Address, blockNumber?: bigint) {
    return profile.standard === "ERC-721"
      ? this.deps.publicClient.readContract({ address: profile.collection, abi: thirdPartyMintAbi, functionName: "balanceOf", args: [recipient], ...(blockNumber === undefined ? {} : { blockNumber }) })
      : this.deps.publicClient.readContract({ address: profile.collection, abi: erc1155BalanceAbi, functionName: "balanceOf", args: [recipient, BigInt(profile.erc1155TokenId ?? "0")], ...(blockNumber === undefined ? {} : { blockNumber }) });
  }
  async prepare(input: ThirdPartyMintInput) {
    const profile = this.deps.registry.require(input.profileId, input.chainId, input.collection, input.mintTarget);
    await Promise.all([this.assertImmutableRuntime(profile.mintTarget, profile.implementationHash), this.assertImmutableRuntime(profile.collection, profile.collectionImplementationHash)]);
    const quantity = digits(input.quantity, "Quantity"); const paymentRaw = digits(input.paymentRaw, "Payment");
    const selected = await this.selected(BigInt(input.ccff00TokenId), input.walletType); const recipient = getAddress(input.recipient);
    const ruleInput = { walletType: input.walletType, executionAddress: selected.wallet.address, authenticatedParent: selected.wallet.controller, recipient, quantity, now: this.now(), phase: input.phase, paymentRaw, allocation: input.allocation ? digits(input.allocation, "Allocation") : undefined, proof: input.proof, authorization: input.authorization, queueTicket: input.queueTicket } as const;
    await validateMintRules(this.deps.publicClient, profile, ruleInput);
    const calldata = this.calldata(profile, recipient, quantity, input);
    const call = { target: profile.mintTarget, value: paymentRaw, calldata, contractRequest: { raw: true, to: profile.mintTarget, data: calldata, account: selected.wallet.address, value: paymentRaw } };
    const envelope = this.pipeline.prepare(selected.driver, { capability: "nft.mint", wallet: selected.wallet, call, intent: input as unknown as Record<string, unknown> });
    const simulated = await this.pipeline.simulate(selected.driver, envelope);
    const refreshed = await this.selected(BigInt(input.ccff00TokenId), input.walletType);
    if (!same(refreshed.wallet.address, selected.wallet.address) || !same(refreshed.wallet.controller, selected.wallet.controller)) throw new Error("Mint wallet authorization changed during preparation.");
    const finalRules = await validateMintRules(this.deps.publicClient, profile, ruleInput);
    if (finalRules.snapshotBlockNumber === undefined || !finalRules.snapshotBlockHash) throw new Error("Mint rule snapshot is incomplete.");
    await Promise.all([
      this.assertImmutableRuntime(profile.mintTarget, profile.implementationHash, finalRules.snapshotBlockNumber),
      this.assertImmutableRuntime(profile.collection, profile.collectionImplementationHash, finalRules.snapshotBlockNumber),
    ]);
    const canonicalSnapshot = await this.deps.publicClient.getBlock({ blockNumber: finalRules.snapshotBlockNumber });
    if (!canonicalSnapshot.hash || canonicalSnapshot.hash.toLowerCase() !== finalRules.snapshotBlockHash.toLowerCase()) throw new Error("Mint rule snapshot changed before preparation completed.");
    const gasPrice = await this.deps.publicClient.getGasPrice(); const gasBalance = await this.deps.publicClient.getBalance({ address: selected.wallet.controller });
    if (gasBalance < simulated.estimatedGas * gasPrice + (input.walletType === "eoa" ? paymentRaw : 0n)) throw new Error("Gas payer lacks native balance for mint payment and gas.");
    if (input.walletType === "ccff00-erc6551" && await this.deps.publicClient.getBalance({ address: selected.wallet.address }) < paymentRaw) throw new Error("Square wallet lacks native payment balance.");
    const recipientBefore = await this.balance(profile, recipient, finalRules.snapshotBlockNumber); const access = createOperationAccess();
    const record: ThirdPartyMintRecord = { id: crypto.randomUUID(), status: "prepared", expiresAt: Date.now() + 5 * 60_000, operationAccessHash: access.hash, profileId: profile.id, profileVersion: profile.version, profile, snapshotBlockNumber: finalRules.snapshotBlockNumber.toString(), snapshotBlockHash: finalRules.snapshotBlockHash, ccff00TokenId: input.ccff00TokenId, walletType: input.walletType, controller: selected.wallet.controller, executionAddress: selected.wallet.address, recipient, quantity: quantity.toString(), paymentRaw: paymentRaw.toString(), recipientBefore: recipientBefore.toString(), from: envelope.from, to: envelope.to, value: envelope.value.toString(), calldata: envelope.calldata, estimatedGas: simulated.estimatedGas.toString() };
    this.deps.store.create(record);
    return { operationId: record.id, operationAccessToken: access.token, status: record.status, expiresAt: record.expiresAt, profileId: profile.id, walletType: record.walletType, executionAddress: record.executionAddress, paymentSource: record.executionAddress, gasPayer: record.controller, transaction: { chainId: 4663, from: record.from, to: record.to, value: record.value, calldata: record.calldata, estimatedGas: record.estimatedGas } };
  }
  private authorized(id: string, token: string) { const record = this.deps.store.get(id); verifyOperationAccess(record.operationAccessHash, token); return record; }
  async confirm(input: { operationId: string; operationAccessToken: string; transactionHash: Hash }) {
    const record = this.authorized(input.operationId, input.operationAccessToken);
    if (record.status === "verified" && record.transactionHash?.toLowerCase() === input.transactionHash.toLowerCase() && record.result) return { operationId: record.id, ...record.result };
    if (record.status === "prepared" && Date.now() > record.expiresAt) { this.deps.store.transition(record.id, ["prepared"], "expired", { error: "Mint operation expired before submission." }); throw new Error("Mint operation expired before submission."); }
    if (record.transactionHash && record.transactionHash.toLowerCase() !== input.transactionHash.toLowerCase()) throw new Error("Mint operation is already bound to another transaction.");
    const transaction = await this.deps.publicClient.getTransaction({ hash: input.transactionHash });
    if (!transaction || !same(transaction.from, record.from) || !transaction.to || !same(transaction.to, record.to) || transaction.input.toLowerCase() !== record.calldata.toLowerCase() || transaction.value !== BigInt(record.value)) throw new Error("Submitted transaction does not match the prepared mint.");
    if (!record.transactionHash && !this.deps.store.transition(record.id, ["prepared"], "submitted", { transactionHash: input.transactionHash }, Date.now())) throw new Error("Mint operation expired or was already claimed.");
    let receipt;
    const receiptStates = ["submitted", "confirmation_unknown", "reconciliation_required", "verification_failed", "confirmed"];
    try { receipt = await this.deps.publicClient.waitForTransactionReceipt({ hash: input.transactionHash, confirmations: this.deps.confirmations, timeout: 120_000 }); }
    catch (error) { this.deps.store.transition(record.id, receiptStates, "confirmation_unknown", { error: publicError(error, "Mint confirmation unknown.") }); throw error; }
    if (receipt.status !== "success") { this.deps.store.transition(record.id, receiptStates, "reverted", { error: "Mint reverted." }); throw new Error("Mint reverted."); }
    try {
      if (!receipt.blockHash) throw new Error("Mint receipt has no block hash.");
      const block = await this.deps.publicClient.getBlock({ blockNumber: receipt.blockNumber });
      if (!block.hash || block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) throw new Error("Mint receipt is not canonical.");
    } catch (error) {
      this.deps.store.transition(record.id, receiptStates, "reconciliation_required", { error: publicError(error, "Mint receipt canonicality is unknown.") });
      throw error;
    }
    const code = await this.deps.publicClient.getCode({ address: record.profile.mintTarget, blockNumber: receipt.blockNumber });
    const collectionCode = await this.deps.publicClient.getCode({ address: record.profile.collection, blockNumber: receipt.blockNumber });
    if (!code || !collectionCode || keccak256(code) !== record.profile.implementationHash || keccak256(collectionCode) !== record.profile.collectionImplementationHash) { this.deps.store.transition(record.id, receiptStates, "verification_failed", { error: "Mint or collection implementation changed at execution." }); throw new Error("Mint or collection implementation changed at execution."); }
    if (!this.deps.store.transition(record.id, receiptStates, "confirmed", { receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash, error: undefined })) throw new Error("Mint receipt could not be persisted.");
    try {
      const quantity = BigInt(record.quantity); const after = await this.balance(record.profile, record.recipient, receipt.blockNumber); const before = BigInt(record.recipientBefore);
      let result: Record<string, unknown>;
      if (record.profile.standard === "ERC-721") {
        const ids: bigint[] = [];
        for (const log of receipt.logs) if (same(log.address, record.profile.collection)) try { const decoded = decodeEventLog({ abi: thirdPartyMintAbi, data: log.data, topics: log.topics }); if (decoded.eventName === "Transfer" && same(decoded.args.from, zeroAddress) && same(decoded.args.to, record.recipient)) ids.push(decoded.args.tokenId); } catch {}
        if (BigInt(after) - before !== quantity || BigInt(ids.length) !== quantity) throw new Error("ERC-721 mint receipt/balance verification failed.");
        for (const id of ids) { const owner = await this.deps.publicClient.readContract({ address: record.profile.collection, abi: thirdPartyMintAbi, functionName: "ownerOf", args: [id], blockNumber: receipt.blockNumber }); if (!same(owner, record.recipient)) throw new Error("Resulting ERC-721 ownership verification failed."); }
        result = { status: "verified", transactionHash: input.transactionHash, mintedQuantity: record.quantity, mintedTokenIds: ids.map(String), recipient: record.recipient };
      } else {
        let eventQuantity = 0n; const expectedId = BigInt(record.profile.erc1155TokenId ?? "0");
        for (const log of receipt.logs) if (same(log.address, record.profile.collection)) try { const decoded = decodeEventLog({ abi: thirdPartyMintAbi, data: log.data, topics: log.topics }); if (decoded.eventName === "TransferSingle" && same(decoded.args.from, zeroAddress) && same(decoded.args.to, record.recipient) && decoded.args.id === expectedId) eventQuantity += decoded.args.value; } catch {}
        if (BigInt(after) - before !== quantity || eventQuantity !== quantity) throw new Error("ERC-1155 mint receipt/balance verification failed.");
        result = { status: "verified", transactionHash: input.transactionHash, mintedQuantity: record.quantity, assetTokenId: expectedId.toString(), recipient: record.recipient };
      }
      if (!this.deps.store.transition(record.id, ["confirmed"], "verified", { result })) throw new Error("Mint verification could not be persisted.");
      return { operationId: record.id, ...result };
    } catch (error) {
      this.deps.store.transition(record.id, ["confirmed"], "verification_failed", { error: publicError(error, "Mint postcondition verification failed.") });
      throw error;
    }
  }
  async status(idOrHash: string, token: string) {
    const record = this.authorized(idOrHash, token);
    if (record.transactionHash && record.receiptBlockHash && ["verified", "confirmed", "verification_failed"].includes(record.status)) try { const receipt = await this.deps.publicClient.getTransactionReceipt({ hash: record.transactionHash }); const block = await this.deps.publicClient.getBlock({ blockNumber: receipt.blockNumber }); if (!receipt.blockHash || !block.hash || receipt.blockHash.toLowerCase() !== record.receiptBlockHash.toLowerCase() || block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: "Mint receipt canonicality changed.", result: undefined, receiptBlockNumber: undefined, receiptBlockHash: undefined }); } catch (error) { this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: publicError(error, "Mint receipt unavailable."), result: undefined, receiptBlockNumber: undefined, receiptBlockHash: undefined }); }
    const stored = this.deps.store.get(record.id); const { operationAccessHash: _hash, ...safe } = { ...stored, error: stored.error ? redactText(stored.error) : undefined }; return Object.fromEntries(Object.entries(safe).filter(([, value]) => value !== undefined));
  }
}
