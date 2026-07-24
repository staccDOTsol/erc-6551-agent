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

import { decodeFunctionData, getAddress, type Address, type Hex } from "viem";
import { feeForwarderAbi, flyDexAggregatorAbi, lifiSwapAbi } from "./abis.js";
import { STONKBROKERS_DEPLOYMENT as D } from "./deployment.js";

export interface LifiQuote {
  tool?: string;
  action?: { fromChainId?: number; toChainId?: number; fromToken?: { address?: string; chainId?: number }; toToken?: { address?: string; chainId?: number }; fromAmount?: string; fromAddress?: string; toAddress?: string; slippage?: number };
  estimate?: { approvalAddress?: string; fromAmount?: string; toAmount?: string; toAmountMin?: string };
  transactionRequest?: { from?: string; to?: string; data?: string; value?: string };
}

export interface QuoteRequest {
  tba: Address;
  sellToken: Address;
  buyToken: Address;
  sellAmountRaw: bigint;
  maxSlippageBps: number;
  quotedAt: number;
}

export interface NestedPolicy { allowedNestedTargets: Set<string>; allowedNestedSelectors: Set<string> }
export interface ValidatedQuote {
  raw: LifiQuote;
  request: QuoteRequest;
  calldata: Hex;
  minimumOutputRaw: bigint;
  estimatedOutputRaw: bigint;
  outerSelector: Hex;
  routeFingerprint: string;
  expiresAt: number;
}

function same(a: string | undefined, b: string): boolean { return !!a && a.toLowerCase() === b.toLowerCase(); }
function raw(value: string | undefined, name: string): bigint {
  if (!value || !/^[1-9]\d*$/.test(value)) throw new Error(`${name} must be a positive raw-unit string.`);
  return BigInt(value);
}

function hexPart(value: Hex, offset: number, length: number): Hex {
  const start = 2 + offset * 2;
  const end = start + length * 2;
  if (value.length < end) throw new Error("Fly packed route is truncated.");
  return `0x${value.slice(start, end)}` as Hex;
}
function packedUint(value: Hex, offset: number, length: number): bigint { return BigInt(hexPart(value, offset, length)); }
function packedAddress(value: Hex, offset: number): Address { return getAddress(hexPart(value, offset, 20)); }
function compressedUint(value: Hex, metadataOffset: number): bigint {
  const shift = Number(packedUint(value, metadataOffset, 1));
  const absolutePointer = Number(packedUint(value, metadataOffset + 1, 2));
  const payloadOffset = absolutePointer - 68;
  if (shift < 0 || shift > 248 || shift % 8 !== 0 || payloadOffset < 0) throw new Error("Fly compressed integer metadata is invalid.");
  return packedUint(value, payloadOffset, 32) >> BigInt(shift);
}

function validateFeeForwarder(callData: Hex, sellToken: Address): bigint {
  const decoded = decodeFunctionData({ abi: feeForwarderAbi, data: callData });
  if (decoded.functionName !== "forwardERC20Fees") throw new Error("FeeForwarder selector could not be decoded.");
  const [token, distributions] = decoded.args;
  if (!same(token, sellToken) || distributions.length !== 1) throw new Error("FeeForwarder token or distribution count is not approved.");
  const distribution = distributions[0];
  if (!same(distribution.recipient, D.approvedFeeRecipient) || distribution.amount <= 0n) throw new Error("FeeForwarder recipient or amount is not approved.");
  return distribution.amount;
}

function validateFlyPayload(callData: Hex, request: QuoteRequest, fromAmount: bigint, minimumOutput: bigint, expectedOutput: bigint): void {
  const decoded = decodeFunctionData({ abi: flyDexAggregatorAbi, data: callData });
  if (decoded.functionName !== "swapWithBackendSignature") throw new Error("Fly DexAggregator selector could not be decoded.");
  const packed = decoded.args[0] as Hex;
  if (!same(packedAddress(packed, 4), D.lifiDiamond)) throw new Error("Fly packed recipient is not the approved LI.FI diamond.");
  if (!same(packedAddress(packed, 24), request.sellToken) || !same(packedAddress(packed, 44), request.buyToken)) throw new Error("Fly packed route assets differ from the request.");
  if (packedUint(packed, 64, 32) !== fromAmount) throw new Error("Fly packed input amount differs from its nested route step.");
  const deadline = compressedUint(packed, 96);
  const nowSeconds = BigInt(Math.floor(request.quotedAt / 1000));
  if (deadline < nowSeconds || deadline > nowSeconds + 900n) throw new Error("Fly packed deadline is expired or unreasonably distant.");
  if (compressedUint(packed, 99) !== minimumOutput || compressedUint(packed, 102) !== expectedOutput) throw new Error("Fly packed output limits differ from the quote.");
  if (compressedUint(packed, 137) > 10_000n) throw new Error("Fly packed retention limit is invalid.");
  if (packedUint(packed, 140, 1) !== 0n) throw new Error("Fly transferFromRouter mode is not approved.");
  if (packedUint(packed, 206, 1) !== 0n) throw new Error("Fly embedded fee arrays are not approved.");
}

export function validateLifiQuote(request: QuoteRequest, quote: LifiQuote, policy: NestedPolicy): ValidatedQuote {
  const { action, estimate, transactionRequest: tx } = quote;
  if (quote.tool !== "fly") throw new Error("Only LI.FI Fly routes are approved.");
  if (action?.fromChainId !== D.chainId || action.toChainId !== D.chainId || action.fromToken?.chainId !== D.chainId || action.toToken?.chainId !== D.chainId) throw new Error("Cross-chain or wrong-chain quote rejected.");
  if (!same(action.fromAddress, request.tba) || !same(action.toAddress, request.tba) || !same(tx?.from, request.tba)) throw new Error("Quote sender and recipient must be the canonical TBA.");
  if (!same(action.fromToken?.address, request.sellToken) || !same(action.toToken?.address, request.buyToken)) throw new Error("Quote assets differ from the request.");
  if (raw(action.fromAmount, "action input") !== request.sellAmountRaw || raw(estimate?.fromAmount, "estimate input") !== request.sellAmountRaw) throw new Error("Quote input amount differs from the exact request.");
  if (!same(tx?.to, D.lifiDiamond)) throw new Error("Quote router is not the approved LI.FI diamond.");
  if (!same(estimate?.approvalAddress, D.lifiDiamond)) throw new Error("Quote spender is not the approved LI.FI diamond.");
  if (!tx?.data || !/^0x[0-9a-fA-F]+$/.test(tx.data) || tx.data.slice(0, 10).toLowerCase() !== D.approvedOuterSelector) throw new Error("Quote outer selector is not approved.");
  if (BigInt(tx.value ?? "-1") !== 0n) throw new Error("Native-token routes are not supported.");
  let decoded;
  try { decoded = decodeFunctionData({ abi: lifiSwapAbi, data: tx.data as Hex }); } catch { throw new Error("Quote route data cannot be fully decoded."); }
  if (decoded.functionName !== "swapTokensMultipleV3ERC20ToERC20") throw new Error("Unsupported swap function.");
  const [, , , receiver, encodedMinimum, swaps] = decoded.args;
  if (!same(receiver, request.tba)) throw new Error("Encoded output recipient is not the canonical TBA.");
  const estimatedOutputRaw = raw(estimate?.toAmount, "estimated output");
  const minimumOutputRaw = raw(estimate?.toAmountMin, "minimum output");
  if (minimumOutputRaw !== encodedMinimum || minimumOutputRaw > estimatedOutputRaw) throw new Error("Encoded minimum output does not match the quote.");
  if (!Number.isInteger(request.maxSlippageBps) || request.maxSlippageBps < 1 || request.maxSlippageBps > 500) throw new Error("Maximum slippage must be an integer from 1 to 500 BPS.");
  const slippageFloor = estimatedOutputRaw * BigInt(10_000 - request.maxSlippageBps) / 10_000n;
  if (minimumOutputRaw < slippageFloor) throw new Error("Quote exceeds maximum slippage.");
  if (swaps.length === 0) throw new Error("Decoded route contains no nested swaps.");
  let previousAsset = request.sellToken;
  let previousAmount = request.sellAmountRaw;
  for (let index = 0; index < swaps.length; index += 1) {
    const swap = swaps[index];
    if (!same(swap.sendingAssetId, previousAsset)) throw new Error("Nested route asset continuity check failed.");
    const receivingAllowed = same(swap.receivingAssetId, request.sellToken) || same(swap.receivingAssetId, request.buyToken);
    if (!receivingAllowed) throw new Error("Nested route contains an unapproved intermediate asset.");
    if (index === 0 && (swap.fromAmount !== request.sellAmountRaw || !swap.requiresDeposit)) throw new Error("First nested route step must deposit the exact requested input.");
    if (index > 0 && (swap.fromAmount > previousAmount || swap.requiresDeposit)) throw new Error("Nested route amount or deposit sequence is invalid.");
    if (!policy.allowedNestedTargets.has(swap.callTo.toLowerCase()) || !policy.allowedNestedTargets.has(swap.approveTo.toLowerCase())) throw new Error("Unknown nested target or spender.");
    const selector = swap.callData.slice(0, 10).toLowerCase();
    if (!/^0x[0-9a-f]{8}$/.test(selector) || !policy.allowedNestedSelectors.has(selector)) throw new Error("Unknown nested selector.");
    const pinnedRoute = D.approvedNestedRoutes.find((route) => route.selector.toLowerCase() === selector);
    if (!pinnedRoute || !same(swap.callTo, pinnedRoute.target) || !same(swap.approveTo, pinnedRoute.target)) throw new Error("Nested target/selector pairing is not approved or decodable.");
    if (selector === "0x332d746b") {
      if (index + 1 >= swaps.length) throw new Error("FeeForwarder step has no following swap.");
      const feeAmount = validateFeeForwarder(swap.callData, request.sellToken);
      if (swaps[index + 1].fromAmount + feeAmount !== swap.fromAmount) throw new Error("FeeForwarder amount does not reconcile with the following swap.");
    } else if (selector === "0x46ec278a") {
      validateFlyPayload(swap.callData, request, swap.fromAmount, minimumOutputRaw, estimatedOutputRaw);
    } else {
      throw new Error("Nested route data has no reviewed complete decoder.");
    }
    previousAsset = swap.receivingAssetId;
    previousAmount = swap.fromAmount;
  }
  if (!same(previousAsset, request.buyToken)) throw new Error("Final nested route asset is not the requested output token.");
  const routeFingerprint = swaps.map((swap) => `${swap.callTo.toLowerCase()}:${swap.approveTo.toLowerCase()}:${swap.callData.slice(0, 10).toLowerCase()}`).join("|");
  return { raw: quote, request: { ...request, tba: getAddress(request.tba), sellToken: getAddress(request.sellToken), buyToken: getAddress(request.buyToken) }, calldata: tx.data as Hex, minimumOutputRaw, estimatedOutputRaw, outerSelector: tx.data.slice(0, 10) as Hex, routeFingerprint, expiresAt: request.quotedAt + 30_000 };
}

export function assertSafeQuoteRefresh(authorized: ValidatedQuote, refreshed: ValidatedQuote): void {
  if (refreshed.request.tba.toLowerCase() !== authorized.request.tba.toLowerCase() ||
      refreshed.request.sellToken.toLowerCase() !== authorized.request.sellToken.toLowerCase() ||
      refreshed.request.buyToken.toLowerCase() !== authorized.request.buyToken.toLowerCase() ||
      refreshed.request.sellAmountRaw !== authorized.request.sellAmountRaw) throw new Error("Refreshed quote changed the authorized trade request.");
  if (refreshed.routeFingerprint !== authorized.routeFingerprint) throw new Error("Refreshed quote changed the authorized route; request and authorize a new quote.");
  if (refreshed.minimumOutputRaw < authorized.minimumOutputRaw) throw new Error("Refreshed quote is worse than the authorized minimum output; request and authorize a new quote.");
}

export function assertQuoteFresh(quote: ValidatedQuote, now = Date.now()): void {
  if (now > quote.expiresAt) throw new Error("Quote expired.");
}
