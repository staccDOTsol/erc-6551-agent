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

import { randomUUID } from "node:crypto";
import { decodeEventLog, encodeFunctionData, getAddress, keccak256, type Address, type Hash, type Hex, type LocalAccount, type PublicClient, type WalletClient } from "viem";
import { ccff00NftAbi } from "../../adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../adapters/ccff00/deployment.js";
import { EoaWalletDriver } from "../../wallets/drivers/eoa.js";
import type { SubmissionMode } from "../../wallets/types.js";
import type { SerializedWriteCoordinator } from "../../state/write-coordinator.js";
import { SerializedWriteCoordinator as WriteCoordinator } from "../../state/write-coordinator.js";
import { resolveNeonWallet, type NeonWallet } from "../../adapters/ccff00/wallet.js";
import { WalletExecutionPipeline } from "../../execution/pipeline.js";
import { createOperationAccess, verifyOperationAccess } from "../../security/operation-access.js";

export const MINT_GAS_FLOOR = 180_000n;
export const mintGasLimit = (estimated: bigint) => {
  const buffered = estimated * 130n / 100n;
  return buffered > MINT_GAS_FLOOR ? buffered : MINT_GAS_FLOOR;
};

export interface MintOperationRecord {
  id: string;
  status: string;
  expiresAt: number;
  parentWallet: Address;
  submissionMode: SubmissionMode;
  quantity: string;
  pricePerToken: string;
  totalValue: string;
  calldata: Hex;
  estimatedGas?: string;
  recommendedGas?: string;
  nonce?: string;
  serializedTransaction?: Hex;
  transactionHash?: Hash;
  receiptBlockNumber?: string;
  receiptBlockHash?: Hash;
  result?: Record<string, unknown>;
  error?: string;
  operationAccessHash: string;
}

export interface MintOperationStore {
  create(record: MintOperationRecord): void;
  get(idOrHash: string): MintOperationRecord;
  update(id: string, patch: Partial<MintOperationRecord>): void;
  transition(id: string, expected: string[], nextStatus: string, patch?: Partial<MintOperationRecord>): boolean;
  pruneExpired(now?: number): number;
  claim(id: string): boolean;
}

export interface MintCapabilityDependencies {
  publicClient: PublicClient;
  store: MintOperationStore;
  confirmations: number;
  mode?: "readonly" | "write";
  walletClient?: WalletClient;
  account?: LocalAccount;
  coordinator?: SerializedWriteCoordinator;
  resolveNeon?: (client: PublicClient, tokenId: bigint, blockNumber?: bigint) => Promise<NeonWallet>;
}

interface SaleSnapshot {
  publicSaleOpen: boolean;
  publicMinted: bigint;
  publicSupply: bigint;
  mintPrice: bigint;
  maxPerMint: bigint;
}

export class Ccff00MintCapability {
  private readonly eoa: EoaWalletDriver;
  private readonly coordinator: SerializedWriteCoordinator;
  private readonly pipeline: WalletExecutionPipeline;
  constructor(readonly deps: MintCapabilityDependencies) {
    this.eoa = new EoaWalletDriver(deps.publicClient);
    this.coordinator = deps.coordinator ?? new WriteCoordinator();
    this.pipeline = new WalletExecutionPipeline(deps.publicClient);
  }

  private authorizedRecord(idOrHash: string, operationAccessToken: string | undefined): MintOperationRecord {
    const record = this.deps.store.get(idOrHash);
    verifyOperationAccess(record.operationAccessHash, operationAccessToken);
    return record;
  }

  private async sale(): Promise<SaleSnapshot> {
    const [publicSaleOpen, publicMinted, publicSupply, mintPrice, maxPerMint] = await Promise.all([
      this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "publicSaleOpen" }),
      this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "publicMinted" }),
      this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "PUBLIC_SUPPLY" }),
      this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "MINT_PRICE" }),
      this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "MAX_PER_MINT" }),
    ]);
    return { publicSaleOpen, publicMinted, publicSupply, mintPrice, maxPerMint };
  }

  private validateSale(sale: SaleSnapshot, quantity: bigint): void {
    if (!sale.publicSaleOpen) throw new Error("CCFF00 public sale is not open.");
    if (quantity <= 0n || quantity > sale.maxPerMint) throw new Error(`Mint quantity must be between 1 and ${sale.maxPerMint}.`);
    if (sale.publicMinted + quantity > sale.publicSupply) throw new Error("Mint quantity exceeds remaining public supply.");
  }

  private async build(record: Pick<MintOperationRecord, "parentWallet" | "submissionMode" | "quantity">) {
    const quantity = BigInt(record.quantity);
    const sale = await this.sale();
    this.validateSale(sale, quantity);
    const parentWallet = getAddress(record.parentWallet);
    const controller = { address: parentWallet, mode: record.submissionMode } as const;
    const wallet = await this.eoa.resolve({ type: "eoa", chainId: D.chainId, address: parentWallet }, controller);
    const calldata = encodeFunctionData({ abi: ccff00NftAbi, functionName: "mint", args: [quantity] });
    const totalValue = sale.mintPrice * quantity;
    const call = {
      target: D.nft,
      value: totalValue,
      calldata,
      contractRequest: { address: D.nft, abi: ccff00NftAbi, functionName: "mint" as const, args: [quantity] as const, value: totalValue },
    };
    const operation = { capability: "ccff00.mint", wallet, call, intent: { parentWallet, quantity: quantity.toString(), totalValue: totalValue.toString() } };
    const envelope = this.pipeline.prepare(this.eoa, operation);
    return { sale, wallet, envelope, calldata, quantity, totalValue };
  }

  async prepare(input: { parentWallet: Address; quantity: bigint; submissionMode: SubmissionMode }) {
    this.deps.store.pruneExpired(Date.now());
    const parentWallet = getAddress(input.parentWallet);
    const built = await this.build({ parentWallet, quantity: input.quantity.toString(), submissionMode: input.submissionMode });
    const access = createOperationAccess();
    const record: MintOperationRecord = {
      id: randomUUID(), status: "prepared", expiresAt: Date.now() + 5 * 60_000, parentWallet, submissionMode: input.submissionMode,
      quantity: input.quantity.toString(), pricePerToken: built.sale.mintPrice.toString(), totalValue: built.totalValue.toString(), calldata: built.calldata,
      operationAccessHash: access.hash,
    };
    this.deps.store.create(record);
    return { ...this.present(record, built.sale), operationAccessToken: access.token };
  }

  async simulate(operationId: string, operationAccessToken: string) {
    const existing = this.authorizedRecord(operationId, operationAccessToken);
    if (Date.now() > existing.expiresAt) throw new Error("Prepared mint operation expired.");
    if (!this.deps.store.transition(operationId, ["prepared", "simulated"], "simulating")) throw new Error("Mint operation cannot be simulated from its current state.");
    const record = this.deps.store.get(operationId);
    try {
      const built = await this.build(record);
      if (built.calldata.toLowerCase() !== record.calldata.toLowerCase() || built.totalValue !== BigInt(record.totalValue) || built.sale.mintPrice !== BigInt(record.pricePerToken)) throw new Error("Prepared mint no longer matches live contract state.");
      const simulated = await this.pipeline.simulate(this.eoa, built.envelope);
      const recommendedGas = mintGasLimit(simulated.estimatedGas);
      if (!this.deps.store.transition(record.id, ["simulating"], "simulated", { estimatedGas: simulated.estimatedGas.toString(), recommendedGas: recommendedGas.toString(), error: undefined })) throw new Error("Mint operation state changed during simulation.");
      return { operationId: record.id, status: "simulated", estimatedGas: simulated.estimatedGas.toString(), recommendedGas: recommendedGas.toString(), transaction: this.transaction(record, recommendedGas) };
    } catch (error) {
      this.deps.store.transition(record.id, ["simulating"], "prepared", { error: error instanceof Error ? error.message : "Mint simulation failed." });
      throw error;
    }
  }

  async execute(operationId: string, operationAccessToken: string) {
    if (this.deps.mode !== "write") throw new Error("Transaction execution is disabled in read-only mode.");
    if (!this.deps.account) throw new Error("Write-mode signer is unavailable.");
    const prepared = this.authorizedRecord(operationId, operationAccessToken);
    if (Date.now() > prepared.expiresAt) throw new Error("Prepared mint operation expired.");
    if (prepared.submissionMode !== "agent-controlled") throw new Error("This mint operation requires an external browser signature.");
    if (!this.deps.store.claim(operationId)) throw new Error("Mint operation has already been executed or is already in progress.");
    return this.coordinator.run(async () => {
      const record = this.deps.store.get(operationId);
      const signer = this.deps.account!;
      try {
        if (signer.address.toLowerCase() !== record.parentWallet.toLowerCase()) throw new Error("Signer is not the prepared parent wallet.");
        const built = await this.build({ ...record, submissionMode: "agent-controlled" });
        if (built.calldata.toLowerCase() !== record.calldata.toLowerCase() || built.totalValue !== BigInt(record.totalValue) || built.sale.mintPrice !== BigInt(record.pricePerToken)) throw new Error("Prepared mint no longer matches live contract state.");
        const simulation = await this.pipeline.simulate(this.eoa, built.envelope);
        const recommendedGas = mintGasLimit(simulation.estimatedGas);
        const nonce = await this.deps.publicClient.getTransactionCount({ address: signer.address, blockTag: "pending" });
        const request = await this.deps.publicClient.prepareTransactionRequest({ account: signer, chain: null, to: built.envelope.to, data: built.envelope.calldata, value: built.envelope.value, gas: recommendedGas, nonce });
        const serializedTransaction = await signer.signTransaction(request as never);
        const transactionHash = keccak256(serializedTransaction);
        if (!this.deps.store.transition(record.id, ["executing"], "signed", { estimatedGas: simulation.estimatedGas.toString(), recommendedGas: recommendedGas.toString(), nonce: nonce.toString(), serializedTransaction, transactionHash, error: undefined })) throw new Error("Signed mint transaction could not be persisted before broadcast.");
        const broadcastHash = await this.deps.publicClient.sendRawTransaction({ serializedTransaction });
        if (broadcastHash.toLowerCase() !== transactionHash.toLowerCase()) throw new Error("Broadcast transaction hash did not match the persisted signed mint.");
        if (!this.deps.store.transition(record.id, ["signed", "submission_unknown"], "submitted")) throw new Error("Mint broadcast state could not be persisted.");
        const receipt = await this.deps.publicClient.waitForTransactionReceipt({ hash: transactionHash, confirmations: this.deps.confirmations, timeout: 120_000 });
        const evidence = { receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash };
        if (receipt.status !== "success") {
          this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "reverted", { ...evidence, error: "Mint transaction reverted." });
          throw new Error("Mint transaction reverted.");
        }
        if (!this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "confirmed", evidence)) throw new Error("Mint receipt could not be persisted for verification.");
        const result = await this.verifyReceipt(record, transactionHash, receipt);
        if (!this.deps.store.transition(record.id, ["confirmed", "verification_failed"], "verified", { result, error: undefined })) throw new Error("Verified mint result could not be persisted.");
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Mint failed.";
        const current = this.deps.store.get(record.id);
        if (current.status === "executing") this.deps.store.transition(record.id, ["executing"], "failed", { error: message });
        else if (current.status === "signed") this.deps.store.transition(record.id, ["signed"], "submission_unknown", { error: message });
        else if (current.status === "submitted") this.deps.store.transition(record.id, ["submitted"], "confirmation_unknown", { error: message });
        else if (current.status === "confirmed") this.deps.store.transition(record.id, ["confirmed"], "verification_failed", { error: message });
        throw error;
      }
    });
  }

  async confirmExternal(input: { operationId: string; transactionHash: Hash; operationAccessToken: string }) {
    const record = this.authorizedRecord(input.operationId, input.operationAccessToken);
    if (!record.transactionHash && Date.now() > record.expiresAt) throw new Error("Prepared mint operation expired.");
    if (record.submissionMode !== "external-signature") throw new Error("This mint operation is reserved for agent-controlled execution.");
    if (record.status === "verified" && record.transactionHash?.toLowerCase() === input.transactionHash.toLowerCase() && record.result) return record.result;
    if (record.transactionHash && record.transactionHash.toLowerCase() !== input.transactionHash.toLowerCase()) throw new Error("Mint operation is already bound to another transaction.");
    const transaction = await this.deps.publicClient.getTransaction({ hash: input.transactionHash });
    if (transaction.from.toLowerCase() !== record.parentWallet.toLowerCase() || transaction.to?.toLowerCase() !== D.nft.toLowerCase() || transaction.input.toLowerCase() !== record.calldata.toLowerCase() || transaction.value !== BigInt(record.totalValue)) throw new Error("External mint transaction does not match the prepared operation.");
    if (!record.transactionHash) {
      if (!this.deps.store.claim(record.id)) throw new Error("Mint operation has already been executed or is already in progress.");
      if (!this.deps.store.transition(record.id, ["executing"], "submitted", { transactionHash: input.transactionHash })) throw new Error("External mint hash could not be persisted.");
    }
    try {
      const receipt = await this.deps.publicClient.waitForTransactionReceipt({ hash: input.transactionHash, confirmations: this.deps.confirmations, timeout: 120_000 });
      const evidence = { receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash };
      if (receipt.status !== "success") {
        this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "reverted", { ...evidence, error: "Mint transaction reverted." });
        throw new Error("Mint transaction reverted.");
      }
      if (!this.deps.store.transition(record.id, ["submitted", "confirmation_unknown"], "confirmed", evidence)) throw new Error("Mint receipt could not be persisted for verification.");
      const result = await this.verifyReceipt(record, input.transactionHash, receipt);
      if (!this.deps.store.transition(record.id, ["confirmed", "verification_failed"], "verified", { result, error: undefined })) throw new Error("Verified mint result could not be persisted.");
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Mint confirmation failed.";
      const current = this.deps.store.get(record.id);
      if (current.status === "submitted") this.deps.store.transition(record.id, ["submitted"], "confirmation_unknown", { error: message });
      else if (current.status === "confirmed") this.deps.store.transition(record.id, ["confirmed"], "verification_failed", { error: message });
      throw error;
    }
  }

  private async verifyReceipt(record: MintOperationRecord, transactionHash: Hash, receipt: { blockNumber: bigint; blockHash?: Hash; logs: readonly any[] }) {
    const decoded = receipt.logs
      .filter((log) => log.address?.toLowerCase() === D.nft.toLowerCase())
      .flatMap((log) => {
        try { return [decodeEventLog({ abi: ccff00NftAbi, data: log.data, topics: log.topics, strict: true }) as any]; }
        catch { return []; }
      });
    const publicMints = decoded.filter((event) => event.eventName === "PublicMint");
    if (publicMints.length !== 1) throw new Error("Mint receipt must contain exactly one CCFF00 PublicMint event.");
    const mint = publicMints[0].args as { minter: Address; firstTokenId: bigint; quantity: bigint; paid: bigint };
    const quantity = BigInt(record.quantity);
    if (mint.minter.toLowerCase() !== record.parentWallet.toLowerCase() || mint.quantity !== quantity || mint.paid !== BigInt(record.totalValue)) throw new Error("PublicMint event does not match the prepared operation.");
    const tokenIds = Array.from({ length: Number(quantity) }, (_, index) => mint.firstTokenId + BigInt(index));
    const zero = "0x0000000000000000000000000000000000000000";
    const resolver = this.deps.resolveNeon ?? resolveNeonWallet;
    const neons = [];
    for (const tokenId of tokenIds) {
      const transfer = decoded.find((event) => event.eventName === "Transfer" && event.args.tokenId === tokenId && event.args.from.toLowerCase() === zero && event.args.to.toLowerCase() === record.parentWallet.toLowerCase());
      if (!transfer) throw new Error(`Mint receipt is missing Transfer verification for token ${tokenId}.`);
      const neon = await resolver(this.deps.publicClient, tokenId, receipt.blockNumber);
      const funded = decoded.find((event) => event.eventName === "TokenBoundAccountFunded" && event.args.tokenId === tokenId && event.args.account.toLowerCase() === neon.canonicalTba.toLowerCase() && event.args.amount === 10_000n * 10n ** 18n);
      if (!funded) throw new Error(`Mint receipt is missing TBA funding verification for token ${tokenId}.`);
      const owner = await this.deps.publicClient.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "ownerOf", args: [tokenId], blockNumber: receipt.blockNumber });
      if (owner.toLowerCase() !== record.parentWallet.toLowerCase() || neon.owner.toLowerCase() !== record.parentWallet.toLowerCase()) throw new Error(`Minted token ${tokenId} ownership verification failed.`);
      neons.push({ tokenId: tokenId.toString(), owner: neon.owner, canonicalTba: neon.canonicalTba, deployed: neon.deployed, activationRequired: neon.activationRequired });
    }
    return { operationId: record.id, status: "verified", parentWallet: record.parentWallet, transactionHash, receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash, quantity: record.quantity, paid: record.totalValue, tokenIds: tokenIds.map(String), neons };
  }

  async recover(operationIdOrHash: string, operationAccessToken: string) {
    if (this.deps.mode !== "write") throw new Error("Mint transaction recovery is disabled in read-only mode.");
    const record = this.authorizedRecord(operationIdOrHash, operationAccessToken);
    const transactionHash = record.transactionHash;
    if (!transactionHash || !record.serializedTransaction || !["signed", "submission_unknown"].includes(record.status)) throw new Error("Mint operation is not eligible for signed transaction recovery.");
    if (keccak256(record.serializedTransaction).toLowerCase() !== transactionHash.toLowerCase()) {
      this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: "Persisted signed mint bytes do not match the deterministic transaction hash.", result: undefined, receiptBlockNumber: undefined, receiptBlockHash: undefined });
      return this.publicRecord(this.deps.store.get(record.id));
    }
    try {
      const rebroadcastHash = await this.deps.publicClient.sendRawTransaction({ serializedTransaction: record.serializedTransaction });
      if (rebroadcastHash.toLowerCase() !== transactionHash.toLowerCase()) {
        this.deps.store.transition(record.id, [record.status], "reconciliation_required", { error: "Recovery broadcast hash did not match the persisted signed mint." });
        return this.publicRecord(this.deps.store.get(record.id));
      }
      this.deps.store.transition(record.id, ["signed", "submission_unknown"], "submitted", { error: undefined });
    } catch (error) {
      this.deps.store.transition(record.id, ["signed"], "submission_unknown", { error: error instanceof Error ? error.message : "Signed mint recovery broadcast is uncertain." });
    }
    return this.status(record.id, operationAccessToken);
  }

  async status(operationIdOrHash: string, operationAccessToken: string) {
    let record = this.authorizedRecord(operationIdOrHash, operationAccessToken);
    const transactionHash = record.transactionHash;
    if (!transactionHash) return this.publicRecord(record);
    const clearStaleEvidence = { result: undefined, receiptBlockNumber: undefined, receiptBlockHash: undefined };
    let receipt;
    try { receipt = await this.deps.publicClient.getTransactionReceipt({ hash: transactionHash }); }
    catch (error) {
      if (["confirmed", "verified", "verification_failed", "reverted"].includes(record.status)) this.deps.store.transition(record.id, [record.status], "reconciliation_required", { ...clearStaleEvidence, error: error instanceof Error ? error.message : "Finalized mint receipt is unavailable." });
      return this.publicRecord(this.deps.store.get(record.id));
    }
    const latestBlock = await this.deps.publicClient.getBlockNumber();
    const confirmations = latestBlock >= receipt.blockNumber ? latestBlock - receipt.blockNumber + 1n : 0n;
    if (confirmations < BigInt(this.deps.confirmations)) {
      if (["confirmed", "verified", "verification_failed", "reverted"].includes(record.status)) this.deps.store.transition(record.id, [record.status], "reconciliation_required", { ...clearStaleEvidence, error: "Mint receipt no longer has the configured confirmations." });
      return this.publicRecord(this.deps.store.get(record.id));
    }
    if (!receipt.blockHash) {
      this.deps.store.transition(record.id, [record.status], "reconciliation_required", { ...clearStaleEvidence, error: "Confirmed mint receipt is missing its block hash." });
      return this.publicRecord(this.deps.store.get(record.id));
    }
    if (record.receiptBlockHash && record.receiptBlockHash.toLowerCase() !== receipt.blockHash.toLowerCase()) {
      this.deps.store.transition(record.id, [record.status], "reconciliation_required", { ...clearStaleEvidence, error: "Mint receipt moved to a new canonical block; re-verification is required." });
      record = this.deps.store.get(record.id);
    }
    const evidence = { receiptBlockNumber: receipt.blockNumber.toString(), receiptBlockHash: receipt.blockHash };
    if (receipt.status !== "success") {
      this.deps.store.transition(record.id, ["signed", "submission_unknown", "submitted", "confirmation_unknown", "confirmed", "verified", "verification_failed", "reconciliation_required"], "reverted", { ...evidence, result: undefined, error: "Mint transaction reverted." });
      return this.publicRecord(this.deps.store.get(record.id));
    }
    this.deps.store.transition(record.id, ["signed", "submission_unknown", "submitted", "confirmation_unknown", "reconciliation_required"], "confirmed", { ...evidence, result: undefined });
    record = this.deps.store.get(record.id);
    if (["confirmed", "verification_failed"].includes(record.status)) {
      try {
        const result = await this.verifyReceipt(record, transactionHash, receipt);
        this.deps.store.transition(record.id, ["confirmed", "verification_failed"], "verified", { result, error: undefined });
      } catch (error) {
        this.deps.store.transition(record.id, ["confirmed"], "verification_failed", { result: undefined, error: error instanceof Error ? error.message : "Mint verification failed." });
      }
    }
    return this.publicRecord(this.deps.store.get(record.id));
  }

  private publicRecord(record: MintOperationRecord): Omit<MintOperationRecord, "serializedTransaction" | "operationAccessHash"> {
    const { serializedTransaction: _secretSignedBytes, operationAccessHash: _secretAccessHash, ...safe } = record;
    return Object.fromEntries(Object.entries(safe).filter(([, value]) => value !== undefined)) as Omit<MintOperationRecord, "serializedTransaction">;
  }

  private transaction(record: MintOperationRecord, gas?: bigint) {
    return { chainId: D.chainId, from: record.parentWallet, to: D.nft, calldata: record.calldata, value: record.totalValue, ...(gas === undefined ? {} : { gas: gas.toString() }) };
  }

  private present(record: MintOperationRecord, sale: SaleSnapshot) {
    return {
      operationId: record.id, status: record.status, parentWallet: record.parentWallet, quantity: record.quantity,
      pricePerToken: record.pricePerToken, totalValue: record.totalValue,
      sale: { publicSaleOpen: sale.publicSaleOpen, publicMinted: sale.publicMinted.toString(), publicSupply: sale.publicSupply.toString(), remaining: (sale.publicSupply - sale.publicMinted).toString(), maxPerMint: sale.maxPerMint.toString() },
      transaction: this.transaction(record),
    };
  }
}
