import type { Address, Hash, Hex } from "viem";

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
  getBalances(tokenId: bigint): Promise<AssetBalance[]>;
}
