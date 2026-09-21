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

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { StonkBrokersAdapter } from "../adapters/stonkbrokers/adapter.js";
import type { Ccff00Adapter } from "../adapters/ccff00/adapter.js";
import type { StonkTradeService } from "../services/trade.js";
import { toolError, toolResult } from "../lib/json.js";
import type { Ccff00MintCapability } from "../capabilities/ccff00/mint.js";
import type { WalletCapability } from "../capabilities/ccff00/wallet.js";
import type { ThirdPartyMintCapability } from "../capabilities/nft/mint.js";
import type { MintProfileRegistry } from "../integrations/mint/registry.js";
import type { MarketplaceCapability } from "../capabilities/nft/marketplace.js";
import type { Account } from "viem";

export interface McpContext { adapter: StonkBrokersAdapter | Ccff00Adapter; trades: StonkTradeService; mints?: Ccff00MintCapability; wallets?: WalletCapability; mintProfiles?: MintProfileRegistry; thirdPartyMints?: ThirdPartyMintCapability; marketplace?: MarketplaceCapability; account?: Account }
const tokenId = z.string().regex(/^[1-9]\d*$/, "Token ID must be a positive digits-only string.");
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const uuid = z.string().uuid();
const operationAccessToken = z.string().min(32).max(200);
const walletType = z.enum(["eoa", "ccff00-erc6551"]);
const assetTokenId = z.string().regex(/^\d+$/, "Asset token ID must be a digits-only string.");
const rawAmount = z.string().regex(/^[1-9]\d*$/, "Amount must be a positive digits-only raw-unit string.");
const quoteSchema = { tokenId, sellToken: address, buyToken: address, sellAmountRaw: z.string().regex(/^[1-9]\d*$/), maxSlippageBps: z.number().int().min(1).max(500) };
const ccffQuoteSchema = { ...quoteSchema, walletType: walletType.optional() };
const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const digits = z.string().regex(/^\d+$/);
const marketplaceOfferItem = z.object({ itemType: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]), token: address, identifierOrCriteria: digits, startAmount: rawAmount, endAmount: rawAmount });
const marketplaceConsiderationItem = marketplaceOfferItem.extend({ recipient: address });
const marketplaceParameters = z.object({ offerer: address, zone: address, offer: z.array(marketplaceOfferItem).min(1).max(8), consideration: z.array(marketplaceConsiderationItem).min(1).max(16), orderType: z.number().int().min(0).max(4), startTime: digits, endTime: rawAmount, zoneHash: bytes32, salt: digits, conduitKey: bytes32, totalOriginalConsiderationItems: z.number().int().positive().max(16) });
const marketplaceOrder = z.object({ parameters: marketplaceParameters, signature: hex.min(132).max(132) });
const marketplaceNft = z.object({ standard: z.enum(["ERC-721", "ERC-1155"]), collection: address, tokenId: assetTokenId, quantity: rawAmount });
const marketplacePayment = z.object({ token: address, maxOrMinRaw: rawAmount, recipients: z.array(z.object({ recipient: address, amountRaw: rawAmount })).max(16).optional() });
function guarded<T extends Record<string, unknown>>(handler: (input: T) => Promise<unknown>) {
  return async (input: T) => { try { return toolResult(await handler(input)); } catch (error) { return toolError(error); } };
}

export function createMcpServer(context: McpContext): McpServer {
  const server = new McpServer({ name: "erc-6551-agent", version: "0.2.0" });
  if (context.adapter.id === "ccff00") {
    const adapter = context.adapter as Ccff00Adapter;
    server.registerTool("get_neon_wallet", { description: "Resolve and independently verify a CCFF00 NFT's canonical ERC-6551 wallet.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => adapter.resolveAccount(BigInt(tokenId))));
    server.registerTool("get_neon_assets", { description: "Read the selected parent or canonical Neon wallet's native and approved ERC-20 assets plus the live CCFF00 trading lock.", inputSchema: { tokenId, walletType: walletType.optional() } }, guarded(async ({ tokenId, walletType }) => adapter.getAssets(BigInt(tokenId), walletType ?? "ccff00-erc6551")));
    server.registerTool("get_neon_balances", { description: "Read raw balances for the selected parent or canonical Neon wallet.", inputSchema: { tokenId, walletType: walletType.optional() } }, guarded(async ({ tokenId, walletType }) => ({ tokenId, walletType: walletType ?? "ccff00-erc6551", tradingEnabled: await adapter.tradingEnabled(), balances: await adapter.getBalances(BigInt(tokenId), walletType ?? "ccff00-erc6551") })));
    server.registerTool("get_neon_activity", { description: "Optional Blockscout convenience: read recent ERC-20 activity. Explicit wallet actions do not depend on this tool.", inputSchema: { tokenId, walletType: walletType.optional() } }, guarded(async ({ tokenId, walletType }) => adapter.getActivity(BigInt(tokenId), walletType ?? "ccff00-erc6551")));
    server.registerTool("get_wallet_token", { description: "Import and directly read any normal Robinhood Chain ERC-20 by contract address for the selected parent or Square wallet.", inputSchema: { tokenId, walletType, tokenAddress: address } }, guarded(async (input) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.getToken({ ccff00TokenId: input.tokenId, walletType: input.walletType, tokenAddress: input.tokenAddress });
    }));
    server.registerTool("discover_wallet_tokens", { description: "Optional Blockscout convenience: discover ERC-20 candidates and directly verify balances. Prefer explicit contract input when supplied by the external agent.", inputSchema: { tokenId, walletType } }, guarded(async (input) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.discoverTokens({ ccff00TokenId: input.tokenId, walletType: input.walletType });
    }));
    server.registerTool("get_wallet_nft", { description: "Import and directly verify an ERC-721 or ERC-1155 by collection and token ID.", inputSchema: { tokenId, walletType, standard: z.enum(["ERC-721", "ERC-1155"]), collection: address, assetTokenId } }, guarded(async (input) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.getNft({ ccff00TokenId: input.tokenId, walletType: input.walletType, standard: input.standard, collection: input.collection, assetTokenId: input.assetTokenId });
    }));
    server.registerTool("discover_wallet_nfts", { description: "Optional Blockscout convenience: discover NFT candidates and directly verify holdings. Prefer explicit collection and token ID input.", inputSchema: { tokenId, walletType } }, guarded(async (input) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.discoverNfts({ ccff00TokenId: input.tokenId, walletType: input.walletType });
    }));
    server.registerTool("prepare_wallet_action", { description: "Prepare and fully simulate one caller-signed native/ERC-20/ERC-721/ERC-1155 transfer or canonical WETH wrap/unwrap.", inputSchema: { tokenId, walletType, action: z.enum(["transfer", "wrap", "unwrap"]), standard: z.enum(["native", "ERC-20", "ERC-721", "ERC-1155"]).optional(), contract: address.optional(), assetTokenId: assetTokenId.optional(), amountRaw: rawAmount.optional(), recipient: address.optional(), acknowledgeControlTransfer: z.boolean().optional() } }, guarded(async (input) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.prepare({ ccff00TokenId: input.tokenId, walletType: input.walletType, action: input.action, standard: input.standard, contract: input.contract, assetTokenId: input.assetTokenId, amountRaw: input.amountRaw ?? (input.standard === "ERC-721" ? "1" : ""), recipient: input.recipient, acknowledgeControlTransfer: input.acknowledgeControlTransfer });
    }));
    server.registerTool("confirm_wallet_action", { description: "Match and reconcile a locally broadcast wallet action, then verify direct asset postconditions.", inputSchema: { operationId: uuid, operationAccessToken, transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) } }, guarded(async ({ operationId, operationAccessToken, transactionHash }) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.confirm({ operationId, operationAccessToken, transactionHash: transactionHash as `0x${string}` });
    }));
    server.registerTool("get_wallet_action_status", { description: "Read one isolated wallet action status without side effects.", inputSchema: { operationIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async ({ operationIdOrHash, operationAccessToken }) => {
      if (!context.wallets) throw new Error("Open wallet capabilities are unavailable.");
      return context.wallets.status(operationIdOrHash, operationAccessToken);
    }));
    server.registerTool("list_nft_mint_profiles", { description: "List explicitly reviewed third-party NFT mint profiles registered on this host.", inputSchema: {} }, guarded(async () => ({ profiles: (context.mintProfiles?.list() ?? []).map((profile) => ({ id: profile.id, chainId: profile.chainId, collection: profile.collection, mintTarget: profile.mintTarget, standard: profile.standard, profile: profile.profile, startTime: profile.startTime, endTime: profile.endTime, automationAllowed: profile.automationAllowed })) })));
    const mintAuthorization = z.object({ deadline: z.number().int().positive(), nonce: z.string().regex(/^0x[0-9a-fA-F]{64}$/), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });
    server.registerTool("prepare_nft_mint", { description: "Validate one registered legitimate mint profile, construct and fully simulate an exact caller-signed parent or Square mint. Never accepts arbitrary calldata.", inputSchema: { profileId: z.string().min(1).max(100), chainId: z.literal(4663), collection: address, mintTarget: address, tokenId, walletType, quantity: rawAmount, recipient: address, phase: z.string().min(1).max(64), paymentRaw: rawAmount, allocation: rawAmount.optional(), proof: z.array(z.string().regex(/^0x[0-9a-fA-F]{64}$/)).max(64).optional(), authorization: mintAuthorization.optional(), queueTicket: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() } }, guarded(async (input) => {
      if (!context.thirdPartyMints) throw new Error("Third-party NFT mint capability is unavailable.");
      return context.thirdPartyMints.prepare({ profileId: input.profileId, chainId: input.chainId, collection: input.collection, mintTarget: input.mintTarget, ccff00TokenId: input.tokenId, walletType: input.walletType, quantity: input.quantity, recipient: input.recipient, phase: input.phase, paymentRaw: input.paymentRaw, allocation: input.allocation, proof: input.proof as `0x${string}`[] | undefined, authorization: input.authorization as any, queueTicket: input.queueTicket as `0x${string}` | undefined });
    }));
    server.registerTool("confirm_nft_mint", { description: "Match a locally broadcast registered-profile mint and verify canonical receipt plus resulting NFT ownership/balance.", inputSchema: { operationId: uuid, operationAccessToken, transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) } }, guarded(async (input) => {
      if (!context.thirdPartyMints) throw new Error("Third-party NFT mint capability is unavailable.");
      return context.thirdPartyMints.confirm({ ...input, transactionHash: input.transactionHash as `0x${string}` });
    }));
    server.registerTool("get_nft_mint_status", { description: "Read one isolated third-party mint status and reconcile receipt canonicality without preparing another mint.", inputSchema: { operationIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async (input) => {
      if (!context.thirdPartyMints) throw new Error("Third-party NFT mint capability is unavailable.");
      return context.thirdPartyMints.status(input.operationIdOrHash, input.operationAccessToken);
    }));
    server.registerTool("prepare_marketplace_fulfillment", { description: "Validate one narrow Seaport 1.6 listing purchase or offer acceptance and fully simulate the exact parent/Square transaction. No arbitrary calldata or marketplace discovery.", inputSchema: { action: z.enum(["buy", "accept-offer"]), chainId: z.literal(4663), tokenId, walletType, wallet: address, order: marketplaceOrder, nft: marketplaceNft, payment: marketplacePayment } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.prepareFulfillment({ ...input, ccff00TokenId: input.tokenId, order: input.order, nft: input.nft, payment: input.payment, now: Math.floor(Date.now() / 1000) } as any);
    }));
    server.registerTool("prepare_marketplace_order_signature", { description: "Prepare narrowly constrained Seaport 1.6 EIP-712 data for a parent EOA listing or offer. Square order signatures remain disabled; publishing is external-agent responsibility.", inputSchema: { action: z.enum(["create-listing", "make-offer"]), tokenId, walletType, order: marketplaceParameters, nft: marketplaceNft, payment: marketplacePayment } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.prepareOrderSignature({ ...input, ccff00TokenId: input.tokenId, order: input.order } as any);
    }));
    server.registerTool("prepare_marketplace_cancellation", { description: "Prepare and simulate one exact onchain Seaport cancellation by the selected parent or Square order maker. This is distinct from OpenSea API delisting.", inputSchema: { chainId: z.literal(4663), tokenId, walletType, order: marketplaceParameters.extend({ counter: digits }) } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.prepareCancellation({ ...input, ccff00TokenId: input.tokenId, order: input.order as any });
    }));
    server.registerTool("prepare_marketplace_approval", { description: "Prepare and simulate an explicit direct-Seaport exact ERC-20 approval, token-specific ERC-721 approval, or warned ERC-1155 collection approval/revocation. Never grants approval silently.", inputSchema: { tokenId, walletType, standard: z.enum(["ERC-20", "ERC-721", "ERC-1155"]), asset: address, assetTokenId: assetTokenId.optional(), amountRaw: rawAmount.optional(), approved: z.boolean() } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.prepareApproval({ ...input, ccff00TokenId: input.tokenId, asset: input.asset as `0x${string}` });
    }));
    server.registerTool("confirm_marketplace_action", { description: "Match one caller-signed marketplace transaction and verify its canonical receipt plus supported NFT/proceeds postconditions.", inputSchema: { operationId: uuid, operationAccessToken, transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.confirm({ ...input, transactionHash: input.transactionHash as `0x${string}` });
    }));
    server.registerTool("get_marketplace_action_status", { description: "Read one isolated CCFF00-side marketplace operation state. Does not query or claim OpenSea publication/delisting state.", inputSchema: { operationIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async (input) => {
      if (!context.marketplace) throw new Error("Marketplace capability is unavailable.");
      return context.marketplace.status(input.operationIdOrHash, input.operationAccessToken);
    }));
    server.registerTool("get_neon_trade_quote", { description: "Request a fully validated exact-input LI.FI/Fly quote. CCFF00 routes fail closed while trading is locked.", inputSchema: ccffQuoteSchema }, guarded(async (input) => adapter.getQuote(input)));
    server.registerTool("simulate_neon_trade", { description: "Simulate the exact selected parent or Square-wallet approval and swap envelopes.", inputSchema: { quoteId: uuid, operationAccessToken } }, guarded(async ({ quoteId, operationAccessToken }) => context.trades.simulate(quoteId, operationAccessToken)));
    server.registerTool("prepare_neon_trade", { description: "Prepare and simulate the next caller-signed CCFF00 trade step without broadcasting. Returns one exact unsigned reset, approval, or swap transaction.", inputSchema: { quoteId: uuid, operationAccessToken } }, guarded(async ({ quoteId, operationAccessToken }) => context.trades.prepareExternal(quoteId, operationAccessToken)));
    server.registerTool("confirm_neon_trade", { description: "Verify a locally broadcast caller-signed trade transaction and return the next unsigned step or final verified result.", inputSchema: { tradeId: uuid, transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/), operationAccessToken } }, guarded(async ({ tradeId, transactionHash, operationAccessToken }) => context.trades.confirmExternal({ tradeId, transactionHash: transactionHash as `0x${string}`, operationAccessToken })));
    server.registerTool("execute_neon_trade", { description: "Execute a validated Neon trade in explicitly enabled write mode.", inputSchema: { quoteId: uuid, operationAccessToken } }, guarded(async ({ quoteId, operationAccessToken }) => context.trades.execute(quoteId, operationAccessToken)));
    server.registerTool("get_neon_trade_status", { description: "Read persisted Neon trade, receipt, verification, and X state.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async ({ tradeIdOrHash, operationAccessToken }) => context.trades.status(tradeIdOrHash, operationAccessToken)));
    server.registerTool("post_neon_trade_to_x", { description: "Post the canonical CCFF00 Agent Trade message for a confirmed balance-verified trade.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async ({ tradeIdOrHash, operationAccessToken }) => context.trades.postToX(tradeIdOrHash, operationAccessToken)));
    const mintQuantity = z.string().regex(/^[1-9]\d*$/, "Quantity must be a positive digits-only string.");
    server.registerTool("prepare_ccff00_mint", { description: "Prepare an exact CCFF00 public mint transaction for the configured authorized EOA.", inputSchema: { quantity: mintQuantity } }, guarded(async ({ quantity }) => {
      if (!context.mints || !context.account) throw new Error("Agent-controlled mint signer is unavailable.");
      return context.mints.prepare({ parentWallet: context.account.address, quantity: BigInt(quantity), submissionMode: "agent-controlled" });
    }));
    server.registerTool("simulate_ccff00_mint", { description: "Revalidate and simulate one prepared CCFF00 mint without broadcasting.", inputSchema: { operationId: uuid, operationAccessToken } }, guarded(async ({ operationId, operationAccessToken }) => {
      if (!context.mints) throw new Error("CCFF00 mint capability is unavailable.");
      return context.mints.simulate(operationId, operationAccessToken);
    }));
    server.registerTool("execute_ccff00_mint", { description: "Execute a prepared and simulated CCFF00 mint through the configured authorized EOA in write mode.", inputSchema: { operationId: uuid, operationAccessToken } }, guarded(async ({ operationId, operationAccessToken }) => {
      if (!context.mints) throw new Error("CCFF00 mint capability is unavailable.");
      return context.mints.execute(operationId, operationAccessToken);
    }));
    server.registerTool("recover_ccff00_mint", { description: "Explicitly rebroadcast a hash-verified persisted CCFF00 signed transaction in write mode, then reconcile its receipt.", inputSchema: { operationIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async ({ operationIdOrHash, operationAccessToken }) => {
      if (!context.mints) throw new Error("CCFF00 mint capability is unavailable.");
      return context.mints.recover(operationIdOrHash, operationAccessToken);
    }));
    server.registerTool("get_ccff00_mint_status", { description: "Read persisted CCFF00 mint preparation, simulation, receipt, and verification status without broadcasting.", inputSchema: { operationIdOrHash: z.string().min(1).max(100), operationAccessToken } }, guarded(async ({ operationIdOrHash, operationAccessToken }) => {
      if (!context.mints) throw new Error("CCFF00 mint capability is unavailable.");
      return context.mints.status(operationIdOrHash, operationAccessToken);
    }));
    return server;
  }
  const adapter = context.adapter as StonkBrokersAdapter;
  server.registerTool("get_broker_wallet", { description: "Resolve and independently verify a StonkBroker NFT's canonical ERC-6551 account.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => adapter.resolveAccount(BigInt(tokenId))));
  server.registerTool("get_broker_assets", { description: "Read the canonical account's native balance, stock inventory, funded token, and initial grant.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => adapter.getAssets(BigInt(tokenId))));
  server.registerTool("get_stock_balances", { description: "Read raw balances for the NFT-declared AAPL, AMZN, and NVDA stock tokens.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => ({ tokenId, balances: await adapter.getBalances(BigInt(tokenId)) })));
  server.registerTool("get_trade_quote", { description: "Request and fully validate one exact-input LI.FI/Fly stock-token quote. Raw units only.", inputSchema: quoteSchema }, guarded(async (input) => adapter.getQuote(input)));
  server.registerTool("simulate_trade", { description: "Simulate required complete outer TBA approval calls and, when allowance permits, the complete outer swap.", inputSchema: { quoteId: uuid } }, guarded(async ({ quoteId }) => context.trades.simulate(quoteId)));
  server.registerTool("execute_trade", { description: "Execute a validated quote in write mode with owner authorization, exact approvals, simulation, receipt, and balance verification.", inputSchema: { quoteId: uuid } }, guarded(async ({ quoteId }) => context.trades.execute(quoteId)));
  server.registerTool("get_trade_status", { description: "Read persisted execution, transaction-step, receipt, balance-verification, and X-post state.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100) } }, guarded(async ({ tradeIdOrHash }) => context.trades.status(tradeIdOrHash)));
  server.registerTool("post_trade_to_x", { description: "Post a server-generated X update for one confirmed, balance-verified trade. No free-form text.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100) } }, guarded(async ({ tradeIdOrHash }) => context.trades.postToX(tradeIdOrHash)));
  return server;
}
