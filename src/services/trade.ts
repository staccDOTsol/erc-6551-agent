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

import { encodeFunctionData, getAddress, type Account, type Address, type Hash, type Hex, type PublicClient, type WalletClient } from "viem";
import type { AgentConfig } from "../env.js";
import { assertSignerOwnsNft, assertWriteMode } from "../security/authorization.js";
import type { SqliteTradeLedger } from "../state/trade-ledger.js";
import type { SerializedWriteCoordinator } from "../state/write-coordinator.js";
import { approvalPlan, verifyTradeBalanceChanges } from "./approvals.js";
import { encodeApproval } from "./outer-call.js";
import { postTextToX } from "./x.js";
import { erc20Abi } from "../core/erc20.js";
import type { ExecutableTradeAdapter } from "../core/adapter.js";
import { assertSafeQuoteRefresh } from "../core/trade-policy.js";
import { EoaWalletDriver } from "../wallets/drivers/eoa.js";
import { WalletExecutionPipeline } from "../execution/pipeline.js";
import type { ControllerContext, ValidatedCapabilityCall, WalletDriver, WalletType } from "../wallets/types.js";

type ExternalQuoteRequest = {
  tokenId: string;
  tba: Address;
  controller?: Address;
  canonicalTba?: Address;
  walletType?: WalletType;
  sellToken: Address;
  buyToken: Address;
  sellAmountRaw: string;
  maxSlippageBps: number;
};

export class StonkTradeService {
  constructor(
    readonly adapter: ExecutableTradeAdapter,
    readonly config: AgentConfig,
    readonly ledger: SqliteTradeLedger,
    readonly coordinator: SerializedWriteCoordinator,
    readonly publicClient: PublicClient,
    readonly walletClient?: WalletClient,
    readonly account?: Account,
  ) {}

  private diamond(): Address { return this.adapter.lifiDiamond; }
  private async assertTradeAllowed(sell: Address, buy: Address): Promise<void> {
    await this.adapter.assertTradeAllowed(sell, buy);
  }
  private async assertTradeWalletEligible(input: { tokenId: bigint; walletType: WalletType; controller: Address; walletAddress: Address }): Promise<void> {
    if (this.adapter.id === "ccff00" && !this.adapter.assertTradeWalletEligible) throw new Error("CCFF00 wallet eligibility verification is unavailable.");
    await this.adapter.assertTradeWalletEligible?.(input);
  }
  private assertQuoteAccess(quoteId: string, operationAccessToken: string | undefined): void {
    if (this.adapter.id !== "ccff00") return;
    if (!this.adapter.assertQuoteAccess) throw new Error("CCFF00 operation isolation is unavailable.");
    this.adapter.assertQuoteAccess(quoteId, operationAccessToken);
  }
  private async allowance(token: Address, owner: Address, blockNumber?: bigint): Promise<bigint> {
    return this.publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [owner, this.diamond()], ...(blockNumber === undefined ? {} : { blockNumber }) });
  }
  private async balance(token: Address, owner: Address, blockNumber?: bigint): Promise<bigint> {
    return this.publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner], ...(blockNumber === undefined ? {} : { blockNumber }) });
  }
  private async assertCanonicalReceipt(receipt: { blockNumber: bigint; blockHash?: Hash }): Promise<void> {
    if (!receipt.blockHash) throw new Error("Transaction receipt is missing its block hash.");
    const block = await this.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    if (!block.hash || block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) throw new Error("Transaction receipt is not in the canonical block.");
  }
  private async simulateOuter(tba: Address, owner: Address | Account, target: Address, calldata: Hex) {
    const request = this.adapter.outerExecuteRequest({ tba, owner: owner as Address, target, calldata });
    const simulation = await this.publicClient.simulateContract(request as never);
    const estimatedGas = await this.publicClient.estimateContractGas(simulation.request as never);
    return { request: simulation.request, estimatedGas };
  }

  async simulate(quoteId: string, operationAccessToken?: string) {
    this.assertQuoteAccess(quoteId, operationAccessToken);
    const { persisted, validated } = this.adapter.loadQuote(quoteId);
    const tokenId = BigInt(persisted.request.tokenId);
    if (this.adapter.id === "ccff00") {
      const request = persisted.request as ExternalQuoteRequest;
      const walletType = request.walletType ?? "ccff00-erc6551";
      const controller: ControllerContext = { address: getAddress(request.controller ?? request.tba), mode: "external-signature" };
      const driver = this.externalDriver(walletType);
      const reference = walletType === "eoa"
        ? { type: "eoa" as const, chainId: 4663, address: getAddress(request.tba) }
        : { type: "ccff00-erc6551" as const, chainId: 4663, tokenId };
      const wallet = await driver.resolve(reference, controller);
      await driver.verifyAuthorization(wallet, controller);
      await this.assertTradeWalletEligible({ tokenId, walletType, controller: wallet.controller, walletAddress: wallet.address });
      await this.assertTradeAllowed(validated.request.sellToken, validated.request.buyToken);
      const currentAllowance = await this.allowance(validated.request.sellToken, wallet.address);
      const pipeline = new WalletExecutionPipeline(this.publicClient);
      const approvals = [];
      for (const amount of approvalPlan(currentAllowance, validated.request.sellAmountRaw)) {
        const calldata = encodeApproval(this.diamond(), amount);
        const call: ValidatedCapabilityCall = {
          target: validated.request.sellToken,
          value: 0n,
          calldata,
          contractRequest: { address: validated.request.sellToken, abi: erc20Abi, functionName: "approve", args: [this.diamond(), amount], account: controller.address },
        };
        const envelope = pipeline.prepare(driver, { capability: "trade", wallet, call, intent: { quoteId, step: amount === 0n ? "approval-reset" : "approval-exact" } });
        const result = await pipeline.simulate(driver, envelope);
        approvals.push({ amountRaw: amount.toString(), estimatedGas: result.estimatedGas.toString() });
      }
      let swap: { simulated: boolean; estimatedGas?: string; reason?: string };
      if (currentAllowance === validated.request.sellAmountRaw) {
        const builder = (this.adapter as ExecutableTradeAdapter & { buildTradeCall?: (validatedQuote: typeof validated, account: Address) => ValidatedCapabilityCall }).buildTradeCall;
        if (!builder) throw new Error("Caller-signed trade call construction is unavailable for this adapter.");
        const call = builder(validated, controller.address);
        const envelope = pipeline.prepare(driver, { capability: "trade", wallet, call, intent: { quoteId, step: "swap" } });
        const result = await pipeline.simulate(driver, envelope);
        swap = { simulated: true, estimatedGas: result.estimatedGas.toString() };
      } else {
        swap = { simulated: false, reason: "Complete swap simulation requires the exact approval to be confirmed first; prepare_neon_trade performs and rechecks it before the caller broadcasts a swap." };
      }
      return { quoteId, tokenId: tokenId.toString(), walletType, walletAddress: wallet.address, tba: request.canonicalTba ?? request.tba, currentAllowanceRaw: currentAllowance.toString(), approvalSimulations: approvals, swap };
    }
    const wallet = await this.adapter.resolveAccount(tokenId);
    await this.assertTradeAllowed(validated.request.sellToken, validated.request.buyToken);
    const currentAllowance = await this.allowance(validated.request.sellToken, wallet.canonicalTba);
    const approvals = [];
    for (const amount of approvalPlan(currentAllowance, validated.request.sellAmountRaw)) {
      const result = await this.simulateOuter(wallet.canonicalTba, wallet.owner, validated.request.sellToken, encodeApproval(this.diamond(), amount));
      approvals.push({ amountRaw: amount.toString(), estimatedGas: result.estimatedGas.toString() });
    }
    let swap: { simulated: boolean; estimatedGas?: string; reason?: string };
    if (currentAllowance === validated.request.sellAmountRaw) {
      const result = await this.simulateOuter(wallet.canonicalTba, wallet.owner, this.diamond(), validated.calldata);
      swap = { simulated: true, estimatedGas: result.estimatedGas.toString() };
    } else {
      swap = { simulated: false, reason: "Complete swap simulation requires the exact approval to be confirmed first; execute_trade performs and rechecks it before any swap broadcast." };
    }
    return { quoteId, tokenId: tokenId.toString(), tba: wallet.canonicalTba, currentAllowanceRaw: currentAllowance.toString(), approvalSimulations: approvals, swap };
  }

  private externalDriver(walletType: WalletType): WalletDriver {
    if (walletType === "eoa") return new EoaWalletDriver(this.publicClient);
    const driver = (this.adapter as ExecutableTradeAdapter & { walletDriver?: WalletDriver }).walletDriver;
    if (this.adapter.id !== "ccff00" || !driver || driver.type !== "ccff00-erc6551") throw new Error("Caller-signed CCFF00 wallet execution is unavailable for this adapter.");
    return driver;
  }

  private async prepareExternalStep(tradeId: string, initialRequest: ExternalQuoteRequest, initialValidated: ReturnType<ExecutableTradeAdapter["loadQuote"]>["validated"]) {
    let request = initialRequest;
    let validated = initialValidated;
    const run = this.ledger.getExternalRun(tradeId);
    const walletType = run.walletType;
    const controller: ControllerContext = { address: getAddress(run.controller), mode: "external-signature" };
    const driver = this.externalDriver(walletType);
    const reference = walletType === "eoa"
      ? { type: "eoa" as const, chainId: 4663, address: getAddress(run.walletAddress) }
      : { type: "ccff00-erc6551" as const, chainId: 4663, tokenId: BigInt(request.tokenId) };
    const wallet = await driver.resolve(reference, controller);
    await driver.verifyAuthorization(wallet, controller);
    await this.assertTradeWalletEligible({ tokenId: BigInt(request.tokenId), walletType, controller: wallet.controller, walletAddress: wallet.address });
    if (wallet.address.toLowerCase() !== run.walletAddress.toLowerCase() || wallet.controller.toLowerCase() !== run.controller.toLowerCase()) throw new Error("Prepared trade wallet authorization changed.");
    await this.assertTradeAllowed(request.sellToken, request.buyToken);

    const currentAllowance = await this.allowance(request.sellToken, wallet.address);
    const amounts = approvalPlan(currentAllowance, BigInt(request.sellAmountRaw));
    const approvalAmount = amounts[0];
    if (approvalAmount === undefined && Date.now() > validated.expiresAt - 10_000) {
      const refreshedSummary = await this.adapter.getQuote({
        tokenId: request.tokenId,
        walletType,
        sellToken: request.sellToken,
        buyToken: request.buyToken,
        sellAmountRaw: request.sellAmountRaw,
        maxSlippageBps: request.maxSlippageBps,
        ...(walletType === "eoa" ? { parentAddress: getAddress(run.controller), canonicalTba: getAddress(request.canonicalTba ?? request.tba) } : {}),
      });
      const refreshed = this.adapter.loadQuote(refreshedSummary.quoteId);
      assertSafeQuoteRefresh(validated, refreshed.validated);
      request = refreshed.persisted.request as ExternalQuoteRequest;
      validated = refreshed.validated;
      this.ledger.updateExternalRunQuote(tradeId, refreshedSummary.quoteId);
    }
    const step = approvalAmount === 0n ? "approval-reset" : approvalAmount !== undefined ? "approval-exact" : "swap";
    let call: ValidatedCapabilityCall;
    if (approvalAmount !== undefined) {
      const calldata = encodeApproval(this.diamond(), approvalAmount);
      call = {
        target: request.sellToken,
        value: 0n,
        calldata,
        contractRequest: { address: request.sellToken, abi: erc20Abi, functionName: "approve", args: [this.diamond(), approvalAmount], account: controller.address },
      };
    } else {
      const builder = (this.adapter as ExecutableTradeAdapter & { buildTradeCall?: (validatedQuote: typeof validated, account: Address) => ValidatedCapabilityCall }).buildTradeCall;
      if (!builder) throw new Error("Caller-signed trade call construction is unavailable for this adapter.");
      call = builder(validated, controller.address);
    }
    const pipeline = new WalletExecutionPipeline(this.publicClient);
    const envelope = pipeline.prepare(driver, { capability: "trade", wallet, call, intent: { tradeId, step } });
    await this.assertTradeAllowed(request.sellToken, request.buyToken);
    const simulation = await pipeline.simulate(driver, envelope);
    await this.assertTradeAllowed(request.sellToken, request.buyToken);
    this.ledger.recordExternalStep({
      tradeId,
      step,
      order: this.ledger.nextExternalStepOrder(tradeId),
      from: envelope.from,
      to: envelope.to,
      value: envelope.value.toString(),
      calldata: envelope.calldata,
      estimatedGas: simulation.estimatedGas.toString(),
    });
    return {
      tradeId,
      status: "prepared",
      step,
      transaction: {
        chainId: wallet.chainId,
        from: envelope.from,
        to: envelope.to,
        value: envelope.value.toString(),
        calldata: envelope.calldata,
        estimatedGas: simulation.estimatedGas.toString(),
      },
    };
  }

  async prepareExternal(quoteId: string, operationAccessToken: string) {
    if (this.adapter.id !== "ccff00") throw new Error("Caller-signed trade execution is currently limited to CCFF00.");
    this.assertQuoteAccess(quoteId, operationAccessToken);
    const loaded = this.adapter.loadQuote(quoteId);
    const request = loaded.persisted.request as ExternalQuoteRequest;
    const walletType = request.walletType ?? "ccff00-erc6551";
    const controller = getAddress(request.controller ?? (walletType === "eoa" ? request.tba : (await this.adapter.resolveAccount(BigInt(request.tokenId))).owner));
    const walletAddress = getAddress(request.tba);
    if (walletType === "eoa" && controller.toLowerCase() !== walletAddress.toLowerCase()) throw new Error("Parent EOA quote controller does not match its execution address.");
    if (walletType === "ccff00-erc6551" && request.canonicalTba && getAddress(request.canonicalTba).toLowerCase() !== walletAddress.toLowerCase()) throw new Error("CCFF00 quote does not target its canonical token-bound account.");
    await this.assertTradeWalletEligible({ tokenId: BigInt(request.tokenId), walletType, controller, walletAddress });
    await this.assertTradeAllowed(request.sellToken, request.buyToken);
    const [sellBefore, buyBefore] = await Promise.all([
      this.balance(request.sellToken, walletAddress),
      this.balance(request.buyToken, walletAddress),
    ]);
    if (sellBefore < BigInt(request.sellAmountRaw)) throw new Error("Trade wallet has insufficient source-token balance.");
    this.ledger.createTrade({ id: quoteId, quoteId, tokenId: request.tokenId });
    if (!this.ledger.claimExternalExecution(quoteId)) throw new Error("This quote has already been executed or is already in progress.");
    this.ledger.createExternalRun({
      tradeId: quoteId,
      walletType,
      walletAddress,
      controller,
      sellBefore: sellBefore.toString(),
      buyBefore: buyBefore.toString(),
      authorizedMinimumOutput: loaded.validated.minimumOutputRaw.toString(),
      executedQuoteId: quoteId,
    });
    return this.prepareExternalStep(quoteId, request, loaded.validated);
  }

  async confirmExternal(input: { tradeId: string; transactionHash: Hash; operationAccessToken: string }) {
    const authorizedTrade = this.ledger.getTrade(input.tradeId);
    this.assertQuoteAccess(authorizedTrade.quoteId, input.operationAccessToken);
    const pending = this.ledger.getPendingExternalStep(input.tradeId);
    if (!pending) throw new Error("No caller-signed trade step is awaiting confirmation.");
    if (pending.status === "submitted" && pending.transactionHash !== input.transactionHash) throw new Error("A different transaction hash is already attached to this step.");
    const transaction = await this.publicClient.getTransaction({ hash: input.transactionHash });
    if (!transaction ||
        transaction.from.toLowerCase() !== pending.from.toLowerCase() ||
        transaction.to?.toLowerCase() !== pending.to.toLowerCase() ||
        transaction.input.toLowerCase() !== pending.calldata.toLowerCase() ||
        transaction.value !== BigInt(pending.value)) throw new Error("Submitted transaction does not match the prepared caller-signed step.");

    const run = this.ledger.getExternalRun(input.tradeId);
    const loaded = this.adapter.loadQuote(run.executedQuoteId, 0);
    const request = loaded.persisted.request as ExternalQuoteRequest;
    const controller: ControllerContext = { address: getAddress(run.controller), mode: "external-signature" };
    const driver = this.externalDriver(run.walletType);
    const reference = run.walletType === "eoa"
      ? { type: "eoa" as const, chainId: 4663, address: getAddress(run.walletAddress) }
      : { type: "ccff00-erc6551" as const, chainId: 4663, tokenId: BigInt(request.tokenId) };
    const wallet = await driver.resolve(reference, controller);
    await driver.verifyAuthorization(wallet, controller);
    if (wallet.address.toLowerCase() !== run.walletAddress.toLowerCase()) throw new Error("Canonical trade wallet changed before confirmation.");

    if (pending.status === "prepared" && !this.ledger.markExternalStepSubmitted(input.tradeId, pending.order, input.transactionHash)) throw new Error("Caller-signed trade step was already claimed.");
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash: input.transactionHash, confirmations: this.config.confirmations, timeout: 120_000 });
    if (receipt.status !== "success") throw new Error(`${pending.step} transaction reverted.`);
    await this.assertCanonicalReceipt(receipt);

    if (pending.step === "approval-reset" || pending.step === "approval-exact") {
      const expected = pending.step === "approval-reset" ? 0n : BigInt(request.sellAmountRaw);
      if (await this.allowance(request.sellToken, wallet.address, receipt.blockNumber) !== expected) throw new Error(`${pending.step} allowance verification failed.`);
      if (!this.ledger.markExternalStepConfirmed(input.tradeId, pending.order, input.transactionHash)) throw new Error("Caller-signed approval step could not be confirmed.");
      return this.prepareExternalStep(input.tradeId, request, loaded.validated);
    }

    const [sellAfter, buyAfter, residualAllowance] = await Promise.all([
      this.balance(request.sellToken, wallet.address, receipt.blockNumber),
      this.balance(request.buyToken, wallet.address, receipt.blockNumber),
      this.allowance(request.sellToken, wallet.address, receipt.blockNumber),
    ]);
    const changes = verifyTradeBalanceChanges({
      sellBefore: BigInt(run.sellBefore),
      sellAfter,
      buyBefore: BigInt(run.buyBefore),
      buyAfter,
      input: BigInt(request.sellAmountRaw),
      minimumOutput: BigInt(run.authorizedMinimumOutput),
      residualAllowance,
    });
    if (!this.ledger.markExternalStepConfirmed(input.tradeId, pending.order, input.transactionHash)) throw new Error("Caller-signed swap step could not be confirmed.");
    const sold = this.adapter.findTradeAsset(request.sellToken);
    const bought = this.adapter.findTradeAsset(request.buyToken);
    const details = {
      transactionHash: input.transactionHash,
      receiptBlockHash: receipt.blockHash!,
      authorizedQuoteId: this.ledger.getTrade(input.tradeId).quoteId,
      executedQuoteId: run.executedQuoteId,
      authorizedMinimumOutputRaw: run.authorizedMinimumOutput,
      executedMinimumOutputRaw: loaded.validated.minimumOutputRaw.toString(),
      soldRaw: changes.soldRaw.toString(),
      boughtRaw: changes.boughtRaw.toString(),
      soldSymbol: sold.symbol,
      boughtSymbol: bought.symbol,
    };
    this.ledger.markBalanceVerified(input.tradeId, details);
    return { tradeId: input.tradeId, status: "balance_verified", ...details, receiptBlockNumber: receipt.blockNumber.toString() };
  }

  async execute(quoteId: string, operationAccessToken?: string) {
    assertWriteMode(this.config.mode);
    this.assertQuoteAccess(quoteId, operationAccessToken);
    if (!this.walletClient || !this.account) throw new Error("Write-mode signer is unavailable.");
    const initial = this.adapter.loadQuote(quoteId);
    if (initial.persisted.request.walletType === "eoa") throw new Error("Parent EOA quotes must use the caller-signed prepare/confirm flow.");
    const tokenId = BigInt(initial.persisted.request.tokenId);
    const tradeId = quoteId;
    this.ledger.createTrade({ id: tradeId, quoteId, tokenId: tokenId.toString() });
    if (!this.ledger.claimExecution(tradeId)) throw new Error("This quote has already been executed or is already in progress.");

    let exactApprovalConfirmed = false;
    let swapSubmissionAttempted = false;
    try {
      return await this.coordinator.run(async () => {
        let wallet = await this.adapter.resolveAccount(tokenId);
        assertSignerOwnsNft(wallet.owner, this.account!.address);
        if (!wallet.deployed) throw new Error("Canonical TBA is not deployed; automatic creation is intentionally not enabled in this MVP.");
        let validated = initial.validated;
        await this.assertTradeAllowed(validated.request.sellToken, validated.request.buyToken);
        const authorizedMinimumOutput = validated.minimumOutputRaw;
        const authorizedQuote = validated;
        let executedQuoteId = quoteId;
        const sellBefore = await this.balance(validated.request.sellToken, wallet.canonicalTba);
        const buyBefore = await this.balance(validated.request.buyToken, wallet.canonicalTba);
        if (sellBefore < validated.request.sellAmountRaw) throw new Error("TBA source balance changed and is now insufficient.");
        const currentAllowance = await this.allowance(validated.request.sellToken, wallet.canonicalTba);
        const amounts = approvalPlan(currentAllowance, validated.request.sellAmountRaw);
        for (let index = 0; index < amounts.length; index += 1) {
          wallet = await this.adapter.resolveAccount(tokenId);
          assertSignerOwnsNft(wallet.owner, this.account!.address);
          const amount = amounts[index];
          await this.assertTradeAllowed(validated.request.sellToken, validated.request.buyToken);
          const step = amount === 0n ? "approval-reset" : "approval-exact";
          const { request } = await this.simulateOuter(wallet.canonicalTba, this.account!, validated.request.sellToken, encodeApproval(this.diamond(), amount));
          const hash = await this.walletClient!.writeContract({ ...(request as object), account: this.account! } as never);
          this.ledger.recordStepSubmitted(tradeId, step, hash);
          let receipt;
          try {
            receipt = await this.publicClient.waitForTransactionReceipt({ hash, confirmations: this.config.confirmations, timeout: 90_000 });
          } catch (error) {
            this.ledger.markApprovalConfirmationUnknown(tradeId, error instanceof Error ? error.message : `${step} confirmation outcome is unknown.`);
            throw error;
          }
          if (receipt.status !== "success") throw new Error(`${step} transaction reverted.`);
          await this.assertCanonicalReceipt(receipt);
          this.ledger.markStepConfirmed(tradeId, step);
          if (amount === validated.request.sellAmountRaw) exactApprovalConfirmed = true;
          const observed = await this.allowance(validated.request.sellToken, wallet.canonicalTba, receipt.blockNumber);
          if (observed !== amount) throw new Error(`${step} allowance verification failed.`);
        }

        if (Date.now() > validated.expiresAt - 10_000) {
          const r = initial.persisted.request;
          const refreshed = await this.adapter.getQuote({ tokenId: r.tokenId, sellToken: r.sellToken, buyToken: r.buyToken, sellAmountRaw: r.sellAmountRaw, maxSlippageBps: r.maxSlippageBps });
          const refreshedValidated = this.adapter.loadQuote(refreshed.quoteId).validated;
          assertSafeQuoteRefresh(authorizedQuote, refreshedValidated);
          validated = refreshedValidated;
          executedQuoteId = refreshed.quoteId;
        }
        wallet = await this.adapter.resolveAccount(tokenId);
        assertSignerOwnsNft(wallet.owner, this.account!.address);
        const finalAllowance = await this.allowance(validated.request.sellToken, wallet.canonicalTba);
        if (finalAllowance !== validated.request.sellAmountRaw) throw new Error("Exact swap allowance is no longer present.");
        if (await this.balance(validated.request.sellToken, wallet.canonicalTba) < validated.request.sellAmountRaw) throw new Error("Source balance changed before swap submission.");
        await this.assertTradeAllowed(validated.request.sellToken, validated.request.buyToken);
        const { request } = await this.simulateOuter(wallet.canonicalTba, this.account!, this.diamond(), validated.calldata);
        swapSubmissionAttempted = true;
        const transactionHash = await this.walletClient!.writeContract({ ...(request as object), account: this.account! } as never) as Hash;
        this.ledger.markSubmitted(tradeId, transactionHash);
        const receipt = await this.publicClient.waitForTransactionReceipt({ hash: transactionHash, confirmations: this.config.confirmations, timeout: 120_000 });
        if (receipt.status !== "success") {
          this.ledger.markVerificationFailed(tradeId, "Swap transaction reverted.");
          throw new Error("Swap transaction reverted.");
        }
        await this.assertCanonicalReceipt(receipt);
        this.ledger.markConfirmed(tradeId);
        let sellAfter: bigint;
        let buyAfter: bigint;
        let residualAllowance: bigint;
        try {
          [sellAfter, buyAfter, residualAllowance] = await Promise.all([
            this.balance(validated.request.sellToken, wallet.canonicalTba, receipt.blockNumber),
            this.balance(validated.request.buyToken, wallet.canonicalTba, receipt.blockNumber),
            this.allowance(validated.request.sellToken, wallet.canonicalTba, receipt.blockNumber),
          ]);
          const changes = verifyTradeBalanceChanges({ sellBefore, sellAfter, buyBefore, buyAfter, input: validated.request.sellAmountRaw, minimumOutput: validated.minimumOutputRaw, residualAllowance });
          const sold = this.adapter.findTradeAsset(validated.request.sellToken);
          const bought = this.adapter.findTradeAsset(validated.request.buyToken);
          const details = { transactionHash, receiptBlockHash: receipt.blockHash!, authorizedQuoteId: quoteId, executedQuoteId, authorizedMinimumOutputRaw: authorizedMinimumOutput.toString(), executedMinimumOutputRaw: validated.minimumOutputRaw.toString(), soldRaw: changes.soldRaw.toString(), boughtRaw: changes.boughtRaw.toString(), soldSymbol: sold.symbol, boughtSymbol: bought.symbol };
          this.ledger.markBalanceVerified(tradeId, details);
          let xPostStatus = "disabled";
          if (this.config.autoPostToX && this.config.xAccessToken) {
            try { await this.postToX(tradeId, operationAccessToken); xPostStatus = "posted"; }
            catch { xPostStatus = "failed_nonfatal"; }
          }
          return { tradeId, tokenId: tokenId.toString(), tba: wallet.canonicalTba, ...details, receiptBlockNumber: receipt.blockNumber.toString(), status: "balance_verified", xPostStatus };
        } catch (error) {
          this.ledger.markVerificationFailed(tradeId, error instanceof Error ? error.message : "Post-receipt verification failed");
          throw error;
        }
      });
    } catch (error) {
      const existing = this.ledger.getTrade(tradeId);
      if (!existing.transactionHash && swapSubmissionAttempted) {
        this.ledger.markSubmissionUnknown(tradeId, error instanceof Error ? error.message : "Swap submission outcome is unknown.");
        throw error;
      }
      if (!existing.transactionHash && exactApprovalConfirmed) {
        try {
          await this.coordinator.run(async () => {
            const wallet = await this.adapter.resolveAccount(tokenId);
            assertSignerOwnsNft(wallet.owner, this.account!.address);
            const observed = await this.allowance(initial.validated.request.sellToken, wallet.canonicalTba);
            if (observed === 0n) return;
            const { request } = await this.simulateOuter(wallet.canonicalTba, this.account!, initial.validated.request.sellToken, encodeApproval(this.diamond(), 0n));
            const hash = await this.walletClient!.writeContract({ ...(request as object), account: this.account! } as never);
            this.ledger.recordStepSubmitted(tradeId, "approval-cleanup", hash);
            const receipt = await this.publicClient.waitForTransactionReceipt({ hash, confirmations: this.config.confirmations, timeout: 90_000 });
            if (receipt.status !== "success") throw new Error("Approval cleanup transaction reverted.");
            await this.assertCanonicalReceipt(receipt);
            this.ledger.markStepConfirmed(tradeId, "approval-cleanup");
            if (await this.allowance(initial.validated.request.sellToken, wallet.canonicalTba, receipt.blockNumber) !== 0n) throw new Error("Approval cleanup did not produce zero allowance.");
          });
        } catch (cleanupError) {
          this.ledger.markCleanupRequired(tradeId, cleanupError instanceof Error ? cleanupError.message : "Approval cleanup requires manual reconciliation.");
          throw error;
        }
      }
      if (!existing.transactionHash) this.ledger.markFailed(tradeId, error instanceof Error ? error.message : "Execution failed");
      throw error;
    }
  }

  async status(id: string, operationAccessToken?: string) {
    let trade = this.ledger.getTrade(id);
    this.assertQuoteAccess(trade.quoteId, operationAccessToken);
    let steps = this.ledger.getSteps(trade.id);
    for (const step of steps.filter((candidate) => candidate.status === "submitted")) {
      try {
        const stepReceipt = await this.publicClient.getTransactionReceipt({ hash: step.transactionHash as Hash });
        if (stepReceipt.status === "success") this.ledger.markStepConfirmed(trade.id, step.step);
      } catch { /* still pending or unavailable; preserve submitted state */ }
    }
    steps = this.ledger.getSteps(trade.id);
    if (trade.status === "approval_confirmation_unknown" && steps.length > 0 && steps.every((step) => step.status === "confirmed")) {
      this.ledger.markApprovalReconciliationRequired(trade.id);
      trade = this.ledger.getTrade(trade.id);
    }
    let receipt;
    if (trade.transactionHash) {
      try {
        const found = await this.publicClient.getTransactionReceipt({ hash: trade.transactionHash as Hash });
        receipt = { status: found.status, blockNumber: found.blockNumber.toString() };
        const expectedBlockHash = trade.details?.receiptBlockHash;
        if (expectedBlockHash) {
          const block = await this.publicClient.getBlock({ blockNumber: found.blockNumber });
          if (!found.blockHash || !block.hash || found.blockHash.toLowerCase() !== expectedBlockHash.toLowerCase() || block.hash.toLowerCase() !== found.blockHash.toLowerCase()) this.ledger.markVerificationFailed(trade.id, "Reconciled trade receipt canonicality changed.");
        }
        if (trade.status === "submitted" && found.status === "success") this.ledger.markConfirmed(trade.id);
        if (["submitted", "confirmed"].includes(trade.status) && found.status !== "success") this.ledger.markVerificationFailed(trade.id, "Reconciled swap receipt reverted.");
        trade = this.ledger.getTrade(trade.id);
      } catch { receipt = { status: "not_found_or_pending" }; }
    }
    const externalStep = trade.status === "external_executing" ? this.ledger.getPendingExternalStep(trade.id) : undefined;
    const externalRun = trade.status === "external_executing" ? this.ledger.getExternalRun(trade.id) : undefined;
    return { ...trade, steps, externalRun, externalStep, receipt };
  }

  async postToX(id: string, operationAccessToken?: string) {
    assertWriteMode(this.config.mode);
    if (!this.config.xAccessToken) throw new Error("X user access token is not configured.");
    const trade = this.ledger.getTrade(id);
    this.assertQuoteAccess(trade.quoteId, operationAccessToken);
    if (trade.status !== "balance_verified" || !trade.details || !trade.transactionHash) throw new Error("Only confirmed, balance-verified trades can be posted.");
    const finalizedReceipt = await this.publicClient.waitForTransactionReceipt({ hash: trade.transactionHash as Hash, confirmations: this.config.confirmations, timeout: 120_000 });
    if (finalizedReceipt.status !== "success") throw new Error("Trade receipt is no longer finalized and successful.");
    if (!this.ledger.claimXPost(trade.id)) throw new Error("Trade was already posted or X posting is already in progress.");
    try {
      const text = this.adapter.formatTradePost({ tokenId: trade.tokenId, transactionHash: trade.transactionHash, soldRaw: trade.details.soldRaw, boughtRaw: trade.details.boughtRaw, soldSymbol: trade.details.soldSymbol, boughtSymbol: trade.details.boughtSymbol });
      const postId = await postTextToX(text, this.config.xAccessToken);
      this.ledger.markXPosted(trade.id, postId);
      return { tradeId: trade.id, postId, status: "posted" };
    } catch (error) {
      this.ledger.markXFailed(trade.id, error instanceof Error ? error.message : "X post failed");
      throw error;
    }
  }
}


