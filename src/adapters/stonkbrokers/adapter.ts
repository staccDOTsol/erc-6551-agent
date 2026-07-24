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
import { getAddress, type Address } from "viem";
import type { PublicClient } from "viem";
import type { AgentConfig } from "../../env.js";
import type { ExecutableTradeAdapter } from "../../core/adapter.js";
import type { SqliteTradeLedger } from "../../state/trade-ledger.js";
import { parseRawAmount } from "../../security/amounts.js";
import { erc20Abi, stonkNftAbi } from "./abis.js";
import { resolveBrokerWallet } from "./broker.js";
import { STONKBROKERS_DEPLOYMENT as D } from "./deployment.js";
import { findStock, verifyStonkBrokersDeployment, type VerifiedDeployment } from "./startup.js";
import { validateLifiQuote, type LifiQuote, type ValidatedQuote } from "./swap-policy.js";
import { outerExecuteRequest } from "../../services/outer-call.js";
import { formatConfirmedTradePost } from "../../services/x.js";

export interface PersistedQuote {
  request: { tokenId: string; tba: Address; sellToken: Address; buyToken: Address; sellAmountRaw: string; maxSlippageBps: number; quotedAt: number };
  raw: LifiQuote;
}

export class StonkBrokersAdapter implements ExecutableTradeAdapter {
  readonly id = "stonkbrokers";
  readonly lifiDiamond = D.lifiDiamond;
  readonly accountExecution = "executeCall" as const;
  private verified?: VerifiedDeployment;
  constructor(readonly client: PublicClient, readonly config: AgentConfig, readonly ledger: SqliteTradeLedger, private readonly fetcher: typeof fetch = fetch) {}

  async verifyStartup(): Promise<void> { this.verified = await verifyStonkBrokersDeployment(this.client); }
  private deployment(): VerifiedDeployment { if (!this.verified) throw new Error("StonkBrokers deployment has not passed startup verification."); return this.verified; }
  private routePolicy() {
    return {
      allowedNestedTargets: new Set([...D.approvedNestedRoutes.map((route) => route.target.toLowerCase()), ...this.config.allowedNestedTargets]),
      allowedNestedSelectors: new Set([...D.approvedNestedRoutes.map((route) => route.selector.toLowerCase()), ...this.config.allowedNestedSelectors]),
    };
  }
  async resolveAccount(tokenId: bigint) { return resolveBrokerWallet(this.client, tokenId); }
  findTradeAsset(address: string) { return findStock(address); }
  async assertTradeAllowed(): Promise<void> {}
  outerExecuteRequest(input: { tba: Address; owner: Address; target: Address; calldata: `0x${string}` }) { return outerExecuteRequest(input); }
  formatTradePost = formatConfirmedTradePost;

  async getBalances(tokenId: bigint) {
    const wallet = await resolveBrokerWallet(this.client, tokenId);
    const stocks = this.deployment().stocks;
    return Promise.all(stocks.map(async (stock) => ({ ...stock, raw: await this.client.readContract({ address: stock.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.canonicalTba] }) })));
  }

  async getAssets(tokenId: bigint) {
    const wallet = await resolveBrokerWallet(this.client, tokenId);
    const [nativeRaw, fundedToken, initialWalletGrant, stocks] = await Promise.all([
      this.client.getBalance({ address: wallet.canonicalTba }),
      this.client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "fundedToken", args: [tokenId] }),
      this.client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "initialWalletGrant", args: [tokenId] }),
      this.getBalances(tokenId),
    ]);
    return { wallet, native: { symbol: "ETH", raw: nativeRaw, decimals: 18 }, fundedToken: getAddress(fundedToken), initialWalletGrant, stocks };
  }

  async getQuote(input: { tokenId: string; walletType?: "eoa" | "ccff00-erc6551"; sellToken: string; buyToken: string; sellAmountRaw: string; maxSlippageBps: number }) {
    if (input.walletType) throw new Error("Wallet selection is currently supported only by the CCFF00 trade flow.");
    const tokenId = BigInt(input.tokenId);
    const wallet = await resolveBrokerWallet(this.client, tokenId);
    const sell = findStock(input.sellToken);
    const buy = findStock(input.buyToken);
    if (sell.symbol === buy.symbol) throw new Error("Sell and buy stock tokens must differ.");
    const maximum = this.config.maxRaw[sell.symbol];
    const sellAmountRaw = parseRawAmount(input.sellAmountRaw, maximum);
    if (!Number.isInteger(input.maxSlippageBps) || input.maxSlippageBps > this.config.maxSlippageBps) throw new Error("Requested slippage exceeds the configured maximum.");
    const balance = await this.client.readContract({ address: sell.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.canonicalTba] });
    if (balance < sellAmountRaw) throw new Error("TBA has insufficient source-token balance.");
    const params = new URLSearchParams({ fromChain: String(D.chainId), toChain: String(D.chainId), fromToken: sell.address, toToken: buy.address, fromAmount: sellAmountRaw.toString(), fromAddress: wallet.canonicalTba, toAddress: wallet.canonicalTba, slippage: String(input.maxSlippageBps / 10_000), allowExchanges: "fly" });
    const response = await this.fetcher(`https://li.quest/v1/quote?${params}`);
    if (!response.ok) throw new Error(`LI.FI/Fly quote unavailable (${response.status}); no fallback route is permitted.`);
    const raw = await response.json() as LifiQuote;
    const quotedAt = Date.now();
    const validated = validateLifiQuote({ tba: wallet.canonicalTba, sellToken: getAddress(sell.address), buyToken: getAddress(buy.address), sellAmountRaw, maxSlippageBps: input.maxSlippageBps, quotedAt }, raw, this.routePolicy());
    const quoteId = randomUUID();
    const payload: PersistedQuote = { request: { tokenId: tokenId.toString(), tba: wallet.canonicalTba, sellToken: validated.request.sellToken, buyToken: validated.request.buyToken, sellAmountRaw: sellAmountRaw.toString(), maxSlippageBps: input.maxSlippageBps, quotedAt }, raw };
    this.ledger.saveQuote({ id: quoteId, tokenId: tokenId.toString(), payload, expiresAt: validated.expiresAt });
    return { quoteId, tokenId: tokenId.toString(), tba: wallet.canonicalTba, sellToken: sell, buyToken: buy, sellAmountRaw: sellAmountRaw.toString(), estimatedOutputRaw: validated.estimatedOutputRaw.toString(), minimumOutputRaw: validated.minimumOutputRaw.toString(), expiresAt: validated.expiresAt };
  }

  loadQuote(quoteId: string, now = Date.now()): { persisted: PersistedQuote; validated: ValidatedQuote } {
    const record = this.ledger.getFreshQuote(quoteId, now);
    const persisted = record.payload as PersistedQuote;
    const r = persisted.request;
    const validated = validateLifiQuote({ tba: r.tba, sellToken: r.sellToken, buyToken: r.buyToken, sellAmountRaw: BigInt(r.sellAmountRaw), maxSlippageBps: r.maxSlippageBps, quotedAt: r.quotedAt }, persisted.raw, this.routePolicy());
    return { persisted, validated };
  }
}
