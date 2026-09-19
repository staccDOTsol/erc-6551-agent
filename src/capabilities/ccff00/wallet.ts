/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { randomUUID } from "node:crypto";
import { encodeFunctionData, getAddress, zeroAddress, type Address, type Hash, type Hex, type PublicClient } from "viem";
import type { Ccff00Adapter } from "../../adapters/ccff00/adapter.js";
import { CCFF00_DEPLOYMENT as D } from "../../adapters/ccff00/deployment.js";

import { discoverErc20Holdings, discoverNftHoldings, openErc20Abi, openErc721Abi, openErc1155Abi, readErc20Asset, readNftAsset, ROBINHOOD_WETH, wethAbi } from "../../adapters/ccff00/assets.js";
import { EoaWalletDriver } from "../../wallets/drivers/eoa.js";
import type { ControllerContext, ValidatedCapabilityCall, WalletDriver, WalletType } from "../../wallets/types.js";
import { WalletExecutionPipeline } from "../../execution/pipeline.js";
import { createOperationAccess, verifyOperationAccess } from "../../security/operation-access.js";
import { redactText } from "../../lib/redact.js";

const MAX_UINT256 = (1n << 256n) - 1n;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const publicError = (error: unknown, fallback: string) => redactText(error instanceof Error ? error.message : fallback);
const positive = (value: string | undefined, label: string): bigint => {
  if (!value || !/^[1-9]\d*$/.test(value)) throw new Error(`${label} must be a positive digits-only raw-unit string.`);
  const parsed = BigInt(value);
  if (parsed > MAX_UINT256) throw new Error(`${label} exceeds uint256.`);
  return parsed;
};
const tokenId = (value: string | undefined): bigint => {
  if (value === undefined || !/^\d+$/.test(value)) throw new Error("Asset token ID must be a digits-only string.");
  return BigInt(value);
};

export type WalletAction = "transfer" | "wrap" | "unwrap";
export type WalletStandard = "native" | "ERC-20" | "ERC-721" | "ERC-1155";
export interface WalletOperationRecord {
  id: string; status: string; expiresAt: number; operationAccessHash: string;
  action: WalletAction; standard: WalletStandard; ccff00TokenId: string; walletType: WalletType;
  controller: Address; walletAddress: Address; from: Address; to: Address; value: string; calldata: Hex; estimatedGas: string;
  paymentSource: Address; gasPayer: Address;
  contract?: Address; assetTokenId?: string; amountRaw: string; recipient: Address;
  sourceBefore?: string; recipientBefore?: string; transactionHash?: Hash; receiptBlockNumber?: string;
  receiptBlockHash?: Hash;
  result?: Record<string, unknown>; error?: string;
}
export interface WalletOperationStore {
  create(record: WalletOperationRecord): void;
  get(idOrHash: string): WalletOperationRecord;
  transition(id: string, expected: string[], status: string, patch?: Partial<WalletOperationRecord>, notExpiredAt?: number): boolean;
}
export interface WalletCapabilityDependencies {
  publicClient: PublicClient; adapter: Ccff00Adapter; store: WalletOperationStore; confirmations: number; fetcher?: typeof fetch;
}
export interface PrepareWalletAction {
  ccff00TokenId: string; walletType: WalletType; action: WalletAction; standard?: WalletStandard;
  contract?: string; assetTokenId?: string; amountRaw?: string; recipient?: string; acknowledgeControlTransfer?: boolean;
}

export class WalletCapability {
  private readonly eoa: EoaWalletDriver;
  private readonly pipeline: WalletExecutionPipeline;
  constructor(readonly deps: WalletCapabilityDependencies) {
    this.eoa = new EoaWalletDriver(deps.publicClient);
    this.pipeline = new WalletExecutionPipeline(deps.publicClient);
  }


  private async selected(token: bigint, walletType: WalletType) {
    const summary = await this.deps.adapter.resolveTradeWallet(token, walletType);
    const controller: ControllerContext = { address: summary.controller, mode: "external-signature" };
    const driver: WalletDriver = walletType === "eoa" ? this.eoa : this.deps.adapter.walletDriver;
    const reference = walletType === "eoa"
      ? { type: "eoa" as const, chainId: D.chainId, address: summary.walletAddress }
      : { type: "ccff00-erc6551" as const, chainId: D.chainId, tokenId: token };
    const wallet = await driver.resolve(reference, controller);
    await driver.verifyAuthorization(wallet, controller);
    await this.deps.adapter.assertTradeWalletEligible({ tokenId: token, walletType, controller: wallet.controller, walletAddress: wallet.address });
    if (!same(wallet.address, summary.walletAddress)) throw new Error("Selected wallet address changed during validation.");
    if (walletType === "ccff00-erc6551" && !summary.deployed) throw new Error("CCFF00 TBA must be activated before this action.");
    return { driver, wallet, controller, summary };
  }

  async getToken(input: { ccff00TokenId: string; walletType: WalletType; tokenAddress: string }) {
    const selected = await this.selected(BigInt(input.ccff00TokenId), input.walletType);
    return { walletType: input.walletType, walletAddress: selected.wallet.address, asset: await readErc20Asset(this.deps.publicClient, input.tokenAddress, selected.wallet.address) };
  }
  async discoverTokens(input: { ccff00TokenId: string; walletType: WalletType }) {
    const selected = await this.selected(BigInt(input.ccff00TokenId), input.walletType);
    return { walletType: input.walletType, walletAddress: selected.wallet.address, assets: await discoverErc20Holdings(this.deps.publicClient, selected.wallet.address, this.deps.fetcher) };
  }
  async getNft(input: { ccff00TokenId: string; walletType: WalletType; standard: "ERC-721" | "ERC-1155"; collection: string; assetTokenId: string }) {
    const selected = await this.selected(BigInt(input.ccff00TokenId), input.walletType);
    return { walletType: input.walletType, walletAddress: selected.wallet.address, asset: await readNftAsset(this.deps.publicClient, { standard: input.standard, collection: input.collection, tokenId: tokenId(input.assetTokenId), owner: selected.wallet.address }) };
  }
  async discoverNfts(input: { ccff00TokenId: string; walletType: WalletType }) {
    const selected = await this.selected(BigInt(input.ccff00TokenId), input.walletType);
    return { walletType: input.walletType, walletAddress: selected.wallet.address, assets: await discoverNftHoldings(this.deps.publicClient, selected.wallet.address, this.deps.fetcher) };
  }

  async prepare(input: PrepareWalletAction) {
    const controllingTokenId = BigInt(input.ccff00TokenId);
    const selected = await this.selected(controllingTokenId, input.walletType);
    const source = selected.wallet.address;
    let standard: WalletStandard;
    let contract: Address | undefined;
    let assetTokenId: bigint | undefined;
    const amount = input.action === "transfer" && input.standard === "ERC-721" ? 1n : positive(input.amountRaw, "Amount");
    let recipient: Address;
    let call: ValidatedCapabilityCall;
    let sourceBefore: bigint | undefined;
    let recipientBefore: bigint | undefined;

    if (input.action === "wrap") {
      standard = "ERC-20"; contract = ROBINHOOD_WETH; recipient = source;
      sourceBefore = await this.deps.publicClient.getBalance({ address: source });
      if (sourceBefore < amount) throw new Error("Wallet has insufficient native ETH.");
      recipientBefore = await this.deps.publicClient.readContract({ address: contract, abi: openErc20Abi, functionName: "balanceOf", args: [source] });
      const calldata = encodeFunctionData({ abi: wethAbi, functionName: "deposit" });
      call = { target: contract, value: amount, calldata, contractRequest: { address: contract, abi: wethAbi, functionName: "deposit", args: [], value: amount, account: source } };
    } else if (input.action === "unwrap") {
      standard = "ERC-20"; contract = ROBINHOOD_WETH; recipient = source;
      sourceBefore = await this.deps.publicClient.readContract({ address: contract, abi: openErc20Abi, functionName: "balanceOf", args: [source] });
      if (sourceBefore < amount) throw new Error("Wallet has insufficient WETH.");
      recipientBefore = await this.deps.publicClient.getBalance({ address: source });
      const calldata = encodeFunctionData({ abi: wethAbi, functionName: "withdraw", args: [amount] });
      call = { target: contract, value: 0n, calldata, contractRequest: { address: contract, abi: wethAbi, functionName: "withdraw", args: [amount], account: source } };
    } else {
      standard = input.standard ?? (() => { throw new Error("Transfer standard is required."); })();
      if (!input.recipient) throw new Error("Recipient is required.");
      recipient = getAddress(input.recipient);
      if (same(recipient, zeroAddress) || same(recipient, source)) throw new Error("Recipient must be nonzero and differ from the source wallet.");
      if (standard === "native") {
        sourceBefore = await this.deps.publicClient.getBalance({ address: source });
        recipientBefore = await this.deps.publicClient.getBalance({ address: recipient });
        if (sourceBefore < amount) throw new Error("Wallet has insufficient native ETH.");
        call = { target: recipient, value: amount, calldata: "0x", contractRequest: { raw: true, to: recipient, data: "0x", value: amount, account: source } };
      } else {
        if (!input.contract) throw new Error("Asset contract is required.");
        contract = getAddress(input.contract);
        const code = await this.deps.publicClient.getCode({ address: contract });
        if (!code || code === "0x") throw new Error("Asset address is not a contract on Robinhood Chain.");
        if (standard === "ERC-20") {
          const asset = await readErc20Asset(this.deps.publicClient, contract, source);
          sourceBefore = BigInt(asset.balanceRaw);
          recipientBefore = await this.deps.publicClient.readContract({ address: contract, abi: openErc20Abi, functionName: "balanceOf", args: [recipient] });
          if (sourceBefore < amount) throw new Error("Wallet has insufficient ERC-20 balance.");
          if (same(contract, D.token) && !(await this.deps.adapter.tradingEnabled())) throw new Error("CCFF00 transfers remain locked onchain.");
          const calldata = encodeFunctionData({ abi: openErc20Abi, functionName: "transfer", args: [recipient, amount] });
          call = { target: contract, value: 0n, calldata, contractRequest: { address: contract, abi: openErc20Abi, functionName: "transfer", args: [recipient, amount], account: source } };
        } else if (standard === "ERC-721") {
          assetTokenId = tokenId(input.assetTokenId);
          const owner = await this.deps.publicClient.readContract({ address: contract, abi: openErc721Abi, functionName: "ownerOf", args: [assetTokenId] });
          if (!same(owner, source)) throw new Error("Wallet does not own this ERC-721 token.");
          if (same(contract, D.nft) && assetTokenId === controllingTokenId && !input.acknowledgeControlTransfer) throw new Error("Transferring the controlling CCFF00 Square requires explicit acknowledgement.");
          if (same(contract, D.nft)) throw new Error("Caller-signed CCFF00 Square transfers are disabled because ownership-cycle safety cannot be enforced atomically.");
          sourceBefore = 1n; recipientBefore = 0n;
          const calldata = encodeFunctionData({ abi: openErc721Abi, functionName: "safeTransferFrom", args: [source, recipient, assetTokenId] });
          call = { target: contract, value: 0n, calldata, contractRequest: { address: contract, abi: openErc721Abi, functionName: "safeTransferFrom", args: [source, recipient, assetTokenId], account: source } };
        } else {
          assetTokenId = tokenId(input.assetTokenId);
          sourceBefore = await this.deps.publicClient.readContract({ address: contract, abi: openErc1155Abi, functionName: "balanceOf", args: [source, assetTokenId] });
          recipientBefore = await this.deps.publicClient.readContract({ address: contract, abi: openErc1155Abi, functionName: "balanceOf", args: [recipient, assetTokenId] });
          if (sourceBefore < amount) throw new Error("Wallet has insufficient ERC-1155 balance.");
          const calldata = encodeFunctionData({ abi: openErc1155Abi, functionName: "safeTransferFrom", args: [source, recipient, assetTokenId, amount, "0x"] });
          call = { target: contract, value: 0n, calldata, contractRequest: { address: contract, abi: openErc1155Abi, functionName: "safeTransferFrom", args: [source, recipient, assetTokenId, amount, "0x"], account: source } };
        }
      }
    }

    let simulated;
    try {
      const envelope = this.pipeline.prepare(selected.driver, { capability: `wallet.${input.action}`, wallet: selected.wallet, call, intent: input as unknown as Record<string, unknown> });
      simulated = await this.pipeline.simulate(selected.driver, envelope);
      if (input.action === "transfer" && standard === "ERC-20" && ![true, "0x", `0x${"0".repeat(63)}1`].includes(simulated.result as never)) throw new Error("ERC-20 transfer simulation returned false or malformed data.");
      const gasPrice = await this.deps.publicClient.getGasPrice();
      const gasBalance = await this.deps.publicClient.getBalance({ address: selected.wallet.controller });
      const gasRequirement = simulated.estimatedGas * gasPrice + (input.walletType === "eoa" ? call.value : 0n);
      if (gasBalance < gasRequirement) throw new Error("Gas payer balance does not cover estimated gas and any parent-funded payment.");
    } catch (error) { throw new Error(`Wallet action simulation failed: ${error instanceof Error ? error.message : "unknown error"}`); }
    const access = createOperationAccess();
    const record: WalletOperationRecord = {
      id: randomUUID(), status: "prepared", expiresAt: Date.now() + 5 * 60_000, operationAccessHash: access.hash,
      action: input.action, standard, ccff00TokenId: input.ccff00TokenId, walletType: input.walletType,
      controller: selected.wallet.controller, walletAddress: selected.wallet.address,
      paymentSource: selected.wallet.address, gasPayer: selected.wallet.controller,
      from: simulated.envelope.from, to: simulated.envelope.to, value: simulated.envelope.value.toString(), calldata: simulated.envelope.calldata, estimatedGas: simulated.estimatedGas.toString(),
      contract, assetTokenId: assetTokenId?.toString(), amountRaw: amount.toString(), recipient,
      sourceBefore: sourceBefore?.toString(), recipientBefore: recipientBefore?.toString(),
    };
    this.deps.store.create(record);
    return { operationId: record.id, operationAccessToken: access.token, status: record.status, expiresAt: record.expiresAt, action: record.action, standard: record.standard, walletType: record.walletType, walletAddress: record.walletAddress, paymentSource: record.paymentSource, gasPayer: record.gasPayer, transaction: { chainId: 4663, from: record.from, to: record.to, value: record.value, calldata: record.calldata, estimatedGas: record.estimatedGas } };
  }

  private authorized(id: string, token: string) {
    const record = this.deps.store.get(id); verifyOperationAccess(record.operationAccessHash, token); return record;
  }
  async confirm(input: { operationId: string; operationAccessToken: string; transactionHash: Hash }) {
    const record = this.authorized(input.operationId, input.operationAccessToken);
    if (record.status === "verified" && record.transactionHash?.toLowerCase() === input.transactionHash.toLowerCase() && record.result) return { operationId: record.id, ...record.result };
    if (record.status === "prepared" && Date.now() > record.expiresAt) {
      if (!this.deps.store.transition(record.id, ["prepared"], "expired", { error: "Wallet operation expired before submission." })) throw new Error("Wallet operation state changed while expiring; check status before retrying.");
      throw new Error("Wallet operation expired before submission.");
    }
    if (record.transactionHash && record.transactionHash.toLowerCase() !== input.transactionHash.toLowerCase()) throw new Error("Wallet operation is already bound to another transaction.");
    const transaction = await this.deps.publicClient.getTransaction({ hash: input.transactionHash });
    if (!transaction || !same(transaction.from, record.from) || !transaction.to || !same(transaction.to, record.to) || transaction.input.toLowerCase() !== record.calldata.toLowerCase() || transaction.value !== BigInt(record.value)) throw new Error("Submitted transaction does not match the prepared wallet operation.");
    if (!record.transactionHash) {
      const claimTime = Date.now();
      if (!this.deps.store.transition(record.id, ["prepared"], "submitted", { transactionHash: input.transactionHash }, claimTime)) {
        const current = this.deps.store.get(record.id);
        if (current.status === "prepared" && current.expiresAt < claimTime) {
          this.deps.store.transition(record.id, ["prepared"], "expired", { error: "Wallet operation expired before submission." });
          throw new Error("Wallet operation expired before submission.");
        }
        throw new Error("Wallet operation was already claimed.");
      }
    }
    let receipt;
    try { receipt = await this.deps.publicClient.waitForTransactionReceipt({ hash: input.transactionHash, confirmations: this.deps.confirmations, timeout: 120_000 }); }
    catch (error) { this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "confirmation_unknown", { error: publicError(error, "Receipt confirmation is unknown.") }); throw error; }
    if (receipt.status !== "success") { this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "reverted", { error: "Wallet operation reverted." }); throw new Error("Wallet operation reverted."); }
    if (!receipt.blockHash) throw new Error("Wallet operation receipt is missing its block hash.");
    const canonical = await this.deps.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    if (!canonical.hash || canonical.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) { this.deps.store.transition(record.id, ["submitted", "confirmation_unknown", "confirmed", "verification_failed"], "reconciliation_required", { error: "Wallet operation receipt is not in the canonical block." }); throw new Error("Wallet operation receipt is not canonical."); }
    if (!this.deps.store.transition(record.id, ["submitted", "confirmation_unknown", "verification_failed"], "confirmed", { receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash, error: undefined })) throw new Error("Wallet operation receipt could not be persisted.");
    const amount = BigInt(record.amountRaw);
    try {
      if (record.action === "wrap") {
        const [wethAfter, nativeAfter] = await Promise.all([
          this.deps.publicClient.readContract({ address: ROBINHOOD_WETH, abi: openErc20Abi, functionName: "balanceOf", args: [record.walletAddress], blockNumber: receipt.blockNumber }),
          this.deps.publicClient.getBalance({ address: record.walletAddress, blockNumber: receipt.blockNumber }),
        ]);
        const gasCost = record.walletType === "eoa" ? receipt.gasUsed * receipt.effectiveGasPrice : 0n;
        if (wethAfter - BigInt(record.recipientBefore ?? "0") !== amount || BigInt(record.sourceBefore ?? "0") - nativeAfter !== amount + gasCost) throw new Error("WETH wrap postcondition failed.");
      } else if (record.action === "unwrap") {
        const [wethAfter, nativeAfter] = await Promise.all([
          this.deps.publicClient.readContract({ address: ROBINHOOD_WETH, abi: openErc20Abi, functionName: "balanceOf", args: [record.walletAddress], blockNumber: receipt.blockNumber }),
          this.deps.publicClient.getBalance({ address: record.walletAddress, blockNumber: receipt.blockNumber }),
        ]);
        const gasCost = record.walletType === "eoa" ? receipt.gasUsed * receipt.effectiveGasPrice : 0n;
        if (BigInt(record.sourceBefore ?? "0") - wethAfter !== amount || nativeAfter + gasCost - BigInt(record.recipientBefore ?? "0") !== amount) throw new Error("WETH unwrap postcondition failed.");
      } else if (record.standard === "ERC-20" && record.contract) {
        const [sourceAfter, recipientAfter] = await Promise.all([
          this.deps.publicClient.readContract({ address: record.contract, abi: openErc20Abi, functionName: "balanceOf", args: [record.walletAddress], blockNumber: receipt.blockNumber }),
          this.deps.publicClient.readContract({ address: record.contract, abi: openErc20Abi, functionName: "balanceOf", args: [record.recipient], blockNumber: receipt.blockNumber }),
        ]);
        if (BigInt(record.sourceBefore ?? "0") - sourceAfter !== amount || recipientAfter - BigInt(record.recipientBefore ?? "0") !== amount) throw new Error("ERC-20 transfer postcondition failed.");
      } else if (record.standard === "ERC-721" && record.contract && record.assetTokenId !== undefined) {
        const owner = await this.deps.publicClient.readContract({ address: record.contract, abi: openErc721Abi, functionName: "ownerOf", args: [BigInt(record.assetTokenId)], blockNumber: receipt.blockNumber });
        if (!same(owner, record.recipient)) throw new Error("ERC-721 transfer postcondition failed.");
      } else if (record.standard === "ERC-1155" && record.contract && record.assetTokenId !== undefined) {
        const [sourceAfter, recipientAfter] = await Promise.all([
          this.deps.publicClient.readContract({ address: record.contract, abi: openErc1155Abi, functionName: "balanceOf", args: [record.walletAddress, BigInt(record.assetTokenId)], blockNumber: receipt.blockNumber }),
          this.deps.publicClient.readContract({ address: record.contract, abi: openErc1155Abi, functionName: "balanceOf", args: [record.recipient, BigInt(record.assetTokenId)], blockNumber: receipt.blockNumber }),
        ]);
        if (BigInt(record.sourceBefore ?? "0") - sourceAfter !== amount || recipientAfter - BigInt(record.recipientBefore ?? "0") !== amount) throw new Error("ERC-1155 transfer postcondition failed.");
      } else if (record.standard === "native") {
        const after = await this.deps.publicClient.getBalance({ address: record.recipient, blockNumber: receipt.blockNumber });
        if (after < BigInt(record.recipientBefore ?? "0") + amount) throw new Error("Native transfer postcondition failed.");
      }
    } catch (error) {
      this.deps.store.transition(record.id, ["confirmed"], "verification_failed", { error: publicError(error, "Wallet operation postcondition failed.") });
      throw error;
    }
    const result = { status: "verified", transactionHash: input.transactionHash, receiptBlockNumber: receipt.blockNumber.toString(), action: record.action, standard: record.standard, walletAddress: record.walletAddress, recipient: record.recipient, amountRaw: record.amountRaw };
    if (!this.deps.store.transition(record.id, ["confirmed"], "verified", { result, receiptBlockHash: receipt.blockHash })) throw new Error("Wallet operation verification could not be persisted.");
    return { operationId: record.id, ...result };
  }
  async status(idOrHash: string, operationAccessToken: string) {
    const record = this.authorized(idOrHash, operationAccessToken);
    if (record.transactionHash && record.receiptBlockHash && ["verified", "confirmed", "verification_failed"].includes(record.status)) {
      try {
        const receipt = await this.deps.publicClient.getTransactionReceipt({ hash: record.transactionHash });
        const block = await this.deps.publicClient.getBlock({ blockNumber: receipt.blockNumber });
        if (!receipt.blockHash || !block.hash || receipt.blockHash.toLowerCase() !== record.receiptBlockHash.toLowerCase() || block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: "Wallet operation receipt canonicality changed." });
      } catch (error) { this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: publicError(error, "Wallet operation receipt is unavailable.") }); }
    }
    const stored = this.deps.store.get(record.id);
    const current = { ...stored, error: stored.error ? redactText(stored.error) : undefined };
    const { operationAccessHash: _hash, ...safe } = current;
    return Object.fromEntries(Object.entries(safe).filter(([, value]) => value !== undefined));
  }
}
