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
import { decodeFunctionData, getAddress, type Address, type Hex, type PublicClient } from "viem";
import type { AgentConfig } from "../../env.js";
import type { ExecutableTradeAdapter } from "../../core/adapter.js";
import type { SqliteTradeLedger } from "../../state/trade-ledger.js";
import { parseRawAmount } from "../../security/amounts.js";
import { ccff00TokenAbi, erc20Abi, lifiSwapAbi } from "./abis.js";
import { CCFF00_DEPLOYMENT as D } from "./deployment.js";
import { resolveNeonWallet } from "./wallet.js";
import { findCcff00Asset, verifyCcff00Deployment, type VerifiedCcff00Deployment } from "./startup.js";
import { validateLifiQuote, type LifiQuote, type ValidatedQuote } from "./swap-policy.js";
import { Ccff00WalletDriver } from "../../wallets/drivers/ccff00-erc6551.js";

export interface PersistedCcff00Quote {
  request: { tokenId: string; tba: Address; controller: Address; canonicalTba: Address; walletType: "eoa" | "ccff00-erc6551"; sellToken: Address; buyToken: Address; sellAmountRaw: string; maxSlippageBps: number; quotedAt: number };
  raw: LifiQuote;
}

export class Ccff00Adapter implements ExecutableTradeAdapter {
  readonly id = "ccff00";
  readonly lifiDiamond = D.lifiDiamond;
  readonly accountExecution = "execute" as const;
  readonly walletDriver: Ccff00WalletDriver;
  private verified?: VerifiedCcff00Deployment;
  constructor(readonly client: PublicClient, readonly config: AgentConfig, readonly ledger: SqliteTradeLedger, private readonly fetcher: typeof fetch = fetch) {
    this.walletDriver = new Ccff00WalletDriver(client);
  }

  async verifyStartup(): Promise<void> { this.verified = await verifyCcff00Deployment(this.client); }
  private deployment(): VerifiedCcff00Deployment { if (!this.verified) throw new Error("CCFF00 deployment has not passed startup verification."); return this.verified; }
  private routePolicy() { return { allowedNestedTargets: new Set([...D.approvedNestedRoutes.map((route) => route.target.toLowerCase()), ...this.config.allowedNestedTargets]), allowedNestedSelectors: new Set([...D.approvedNestedRoutes.map((route) => route.selector.toLowerCase()), ...this.config.allowedNestedSelectors]) }; }
  async resolveAccount(tokenId: bigint) {
    const wallet = await this.walletDriver.resolve(
      { type: "ccff00-erc6551", chainId: D.chainId, tokenId },
      { address: "0x0000000000000000000000000000000000000000", mode: "external-signature" },
    );
    return wallet.metadata as unknown as Awaited<ReturnType<typeof resolveNeonWallet>>;
  }
  async resolveTradeWallet(tokenId: bigint, walletType: "eoa" | "ccff00-erc6551") {
    const wallet = await this.resolveAccount(tokenId);
    return {
      tokenId,
      walletType,
      controller: wallet.owner,
      walletAddress: walletType === "eoa" ? wallet.owner : wallet.canonicalTba,
      canonicalTba: wallet.canonicalTba,
      deployed: wallet.deployed,
    };
  }
  findTradeAsset(address: string) { return findCcff00Asset(address); }

  async tradingEnabled(): Promise<boolean> {
    return this.client.readContract({ address: D.token, abi: ccff00TokenAbi, functionName: "tradingEnabled" });
  }
  async assertTradeAllowed(sellToken: Address, buyToken: Address): Promise<void> {
    if ((sellToken.toLowerCase() === D.token.toLowerCase() || buyToken.toLowerCase() === D.token.toLowerCase()) && !(await this.tradingEnabled())) throw new Error("CCFF00 trading is locked onchain; quotes, approvals, simulations, and executions involving CCFF00 are disabled.");
  }
  outerExecuteRequest(input: { tba: Address; owner: Address; target: Address; calldata: Hex }) {
    const wallet = { type: "ccff00-erc6551" as const, chainId: D.chainId, address: input.tba, controller: input.owner, currentOwner: input.owner, submissionMode: "agent-controlled" as const, simulationTarget: input.tba };
    const call = { target: input.target, value: 0n, calldata: input.calldata, contractRequest: {} };
    return this.walletDriver.buildExecutionEnvelope(wallet, call).contractRequest;
  }
  buildTradeCall(validated: ValidatedQuote, account: Address) {
    const decoded = decodeFunctionData({ abi: lifiSwapAbi, data: validated.calldata });
    if (decoded.functionName !== "swapTokensMultipleV3ERC20ToERC20") throw new Error("Validated LI.FI trade call has an unsupported function.");
    return {
      target: D.lifiDiamond,
      value: 0n,
      calldata: validated.calldata,
      contractRequest: { address: D.lifiDiamond, abi: lifiSwapAbi, functionName: decoded.functionName, args: decoded.args, account },
    };
  }
  formatTradePost(trade: { tokenId: string; transactionHash: string; soldRaw: string; boughtRaw: string; soldSymbol: string; boughtSymbol: string }): string {
    return `CCFF00 Agent Trade\n\nNeon #${trade.tokenId} swapped ${trade.soldRaw} ${trade.soldSymbol}\nfor ${trade.boughtRaw} ${trade.boughtSymbol} on Robinhood Chain.\nYOUR NFT IS THE WALLET.\n${D.explorerUrl}/tx/${trade.transactionHash}`;
  }

  async getBalances(tokenId: bigint) {
    const wallet = await this.resolveAccount(tokenId);
    return Promise.all(D.assets.map(async (asset) => ({ ...asset, raw: await this.client.readContract({ address: asset.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.canonicalTba] }) })));
  }
  async getAssets(tokenId: bigint) {
    const wallet = await this.resolveAccount(tokenId);
    const [nativeRaw, balances, tradingEnabled] = await Promise.all([this.client.getBalance({ address: wallet.canonicalTba }), this.getBalances(tokenId), this.tradingEnabled()]);
    return { wallet, native: { symbol: "ETH", raw: nativeRaw, decimals: 18 }, balances, ccff00: { address: D.token, tradingEnabled, locked: !tradingEnabled } };
  }
  async getActivity(tokenId: bigint) {
    const wallet = await this.resolveAccount(tokenId);
    const response = await this.fetcher(`${D.explorerUrl}/api/v2/addresses/${wallet.canonicalTba}/token-transfers?type=ERC-20`);
    if (!response.ok) throw new Error(`Blockscout activity unavailable (${response.status}).`);
    const body = await response.json() as { items?: unknown[]; next_page_params?: unknown };
    return { tokenId: tokenId.toString(), tba: wallet.canonicalTba, items: Array.isArray(body.items) ? body.items.slice(0, 25) : [], hasMore: !!body.next_page_params };
  }

  async getQuote(input: { tokenId: string; walletType?: "eoa" | "ccff00-erc6551"; sellToken: string; buyToken: string; sellAmountRaw: string; maxSlippageBps: number }) {
    const tokenId = BigInt(input.tokenId);
    const walletType = input.walletType ?? "ccff00-erc6551";
    const wallet = await this.resolveTradeWallet(tokenId, walletType);
    if (walletType === "ccff00-erc6551" && !wallet.deployed) throw new Error("CCFF00 TBA is not activated; this adapter will not activate it automatically.");
    const sell = findCcff00Asset(input.sellToken);
    const buy = findCcff00Asset(input.buyToken);
    if (sell.symbol === buy.symbol) throw new Error("Sell and buy tokens must differ.");
    await this.assertTradeAllowed(sell.address, buy.address);
    const sellAmountRaw = parseRawAmount(input.sellAmountRaw, this.config.maxRaw[sell.symbol]);
    if (!Number.isInteger(input.maxSlippageBps) || input.maxSlippageBps > this.config.maxSlippageBps) throw new Error("Requested slippage exceeds the configured maximum.");
    const balance = await this.client.readContract({ address: sell.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.walletAddress] });
    if (balance < sellAmountRaw) throw new Error("Trade wallet has insufficient source-token balance.");
    const params = new URLSearchParams({ fromChain: String(D.chainId), toChain: String(D.chainId), fromToken: sell.address, toToken: buy.address, fromAmount: sellAmountRaw.toString(), fromAddress: wallet.walletAddress, toAddress: wallet.walletAddress, slippage: String(input.maxSlippageBps / 10_000), allowExchanges: "fly" });
    const response = await this.fetcher(`https://li.quest/v1/quote?${params}`);
    if (!response.ok) throw new Error(`LI.FI/Fly quote unavailable (${response.status}); no fallback route is permitted.`);
    const raw = await response.json() as LifiQuote;
    const quotedAt = Date.now();
    const validated = validateLifiQuote({ tba: wallet.walletAddress, sellToken: getAddress(sell.address), buyToken: getAddress(buy.address), sellAmountRaw, maxSlippageBps: input.maxSlippageBps, quotedAt }, raw, this.routePolicy());
    const quoteId = randomUUID();
    const payload: PersistedCcff00Quote = { request: { tokenId: tokenId.toString(), tba: wallet.walletAddress, controller: wallet.controller, canonicalTba: wallet.canonicalTba, walletType, sellToken: validated.request.sellToken, buyToken: validated.request.buyToken, sellAmountRaw: sellAmountRaw.toString(), maxSlippageBps: input.maxSlippageBps, quotedAt }, raw };
    this.ledger.saveQuote({ id: quoteId, tokenId: tokenId.toString(), payload, expiresAt: validated.expiresAt });
    return { quoteId, tokenId: tokenId.toString(), walletType, walletAddress: wallet.walletAddress, controller: wallet.controller, canonicalTba: wallet.canonicalTba, tba: wallet.canonicalTba, sellToken: sell, buyToken: buy, sellAmountRaw: sellAmountRaw.toString(), estimatedOutputRaw: validated.estimatedOutputRaw.toString(), minimumOutputRaw: validated.minimumOutputRaw.toString(), expiresAt: validated.expiresAt };
  }
  loadQuote(quoteId: string, now = Date.now()): { persisted: PersistedCcff00Quote; validated: ValidatedQuote } {
    const record = this.ledger.getFreshQuote(quoteId, now);
    const persisted = record.payload as PersistedCcff00Quote;
    const r = persisted.request;
    const validated = validateLifiQuote({ tba: r.tba, sellToken: r.sellToken, buyToken: r.buyToken, sellAmountRaw: BigInt(r.sellAmountRaw), maxSlippageBps: r.maxSlippageBps, quotedAt: r.quotedAt }, persisted.raw, this.routePolicy());
    return { persisted, validated };
  }
}
