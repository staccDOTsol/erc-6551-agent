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

import type { Address, Hash, Hex } from "viem";
import type { ValidatedCapabilityCall, WalletType } from "../wallets/types.js";

export interface ResolvedTokenBoundAccount {
  tokenId: bigint;
  owner: Address;
  canonicalTba: Address;
  deployed: boolean;
}

export interface AssetBalance { symbol: string; address: Address; decimals: number; raw: bigint }
export interface ExactInputQuoteRequest { tokenId: bigint; sellToken: Address; buyToken: Address; sellAmountRaw: bigint; maxSlippageBps: number }
export interface StoredQuoteSummary { quoteId: string; tokenId: string; sellToken: Address; buyToken: Address; sellAmountRaw: string; estimatedOutputRaw: string; minimumOutputRaw: string; expiresAt: number }
export interface ConfirmedExecution { tradeId: string; transactionHash: Hash; soldRaw: bigint; boughtRaw: bigint; soldSymbol: string; boughtSymbol: string }
export interface OuterCall { tba: Address; target: Address; value: bigint; calldata: Hex }

export interface Erc6551CollectionAdapter {
  readonly id: string;
  verifyStartup(): Promise<void>;
  resolveAccount(tokenId: bigint): Promise<ResolvedTokenBoundAccount>;
  getBalances(tokenId: bigint, walletType?: WalletType): Promise<AssetBalance[]>;
}

export interface TradeAsset { symbol: string; address: Address; decimals: number }
export interface ValidatedTradeQuote {
  raw: unknown;
  request: { tba: Address; sellToken: Address; buyToken: Address; sellAmountRaw: bigint; maxSlippageBps: number; quotedAt: number };
  calldata: Hex;
  minimumOutputRaw: bigint;
  estimatedOutputRaw: bigint;
  outerSelector: Hex;
  routeFingerprint: string;
  expiresAt: number;
}

export interface ExecutableTradeAdapter extends Erc6551CollectionAdapter {
  readonly lifiDiamond: Address;
  readonly accountExecution: "executeCall" | "execute";
  getQuote(input: { tokenId: string; walletType?: WalletType; sellToken: string; buyToken: string; sellAmountRaw: string; maxSlippageBps: number; parentAddress?: Address; canonicalTba?: Address }): Promise<{ quoteId: string }>;
  loadQuote(quoteId: string, now?: number): { persisted: { request: { tokenId: string; tba: Address; controller?: Address; canonicalTba?: Address; walletType?: WalletType; sellToken: Address; buyToken: Address; sellAmountRaw: string; maxSlippageBps: number } }; validated: ValidatedTradeQuote };
  buildTradeCall?(validated: ValidatedTradeQuote, account: Address): ValidatedCapabilityCall;
  findTradeAsset(address: string): TradeAsset;
  assertTradeAllowed(sellToken: Address, buyToken: Address): Promise<void>;
  assertTradeWalletEligible?(input: { tokenId: bigint; walletType: WalletType; controller: Address; walletAddress: Address }): Promise<void>;
  assertQuoteAccess?(quoteId: string, operationAccessToken: string | undefined): void;
  outerExecuteRequest(input: { tba: Address; owner: Address; target: Address; calldata: Hex }): Record<string, unknown>;
  formatTradePost(trade: { tokenId: string; transactionHash: string; soldRaw: string; boughtRaw: string; soldSymbol: string; boughtSymbol: string }): string;
}
