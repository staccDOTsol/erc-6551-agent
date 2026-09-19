/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { encodeFunctionData, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { validateLifiQuote } from "../../src/adapters/ccff00/swap-policy.js";
import { feeForwarderAbi, flyDexAggregatorAbi, lifiSwapAbi } from "../../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

const wallet = "0x1111111111111111111111111111111111111111" as Address;
const sell = "0x6666666666666666666666666666666666666666" as Address;
const buy = "0x7777777777777777777777777777777777777777" as Address;
const fee = D.approvedNestedRoutes[0];
const dex = D.approvedNestedRoutes[1];
function put(buffer: Buffer, offset: number, value: Hex) { Buffer.from(value.slice(2), "hex").copy(buffer, offset); }
function uint(buffer: Buffer, offset: number, length: number, value: bigint) { Buffer.from(value.toString(16).padStart(length * 2, "0"), "hex").copy(buffer, offset); }
function flyData(): Hex {
  const payload = Buffer.alloc(300);
  put(payload, 0, "0x04020100"); put(payload, 4, D.lifiDiamond); put(payload, 24, sell); put(payload, 44, buy); uint(payload, 64, 32, 997n);
  payload[96] = 224; payload.writeUInt16BE(276, 97); payload[99] = 224; payload.writeUInt16BE(281, 100); payload[102] = 224; payload.writeUInt16BE(286, 103); payload[137] = 240; payload.writeUInt16BE(291, 138);
  uint(payload, 208, 4, 301n); uint(payload, 213, 4, 941n); uint(payload, 218, 4, 950n); uint(payload, 223, 2, 10_000n);
  return encodeFunctionData({ abi: flyDexAggregatorAbi, functionName: "swapWithBackendSignature", args: [`0x${payload.toString("hex")}`] });
}
function calldata(): Hex {
  const feeData = encodeFunctionData({ abi: feeForwarderAbi, functionName: "forwardERC20Fees", args: [sell, [{ recipient: D.approvedFeeRecipient, amount: 3n }]] });
  return encodeFunctionData({ abi: lifiSwapAbi, functionName: "swapTokensMultipleV3ERC20ToERC20", args: [`0x${"22".repeat(32)}`, "lifi", "", wallet, 941n, [
    { callTo: fee.target, approveTo: fee.target, sendingAssetId: sell, receivingAssetId: sell, fromAmount: 1000n, callData: feeData, requiresDeposit: true },
    { callTo: dex.target, approveTo: dex.target, sendingAssetId: sell, receivingAssetId: buy, fromAmount: 997n, callData: flyData(), requiresDeposit: false },
  ]] });
}

describe("open ERC-20 Fly route policy", () => {
  it("accepts arbitrary ERC-20 addresses only through the fully decoded approved route", () => {
    const result = validateLifiQuote(
      { tba: wallet, sellToken: sell, buyToken: buy, sellAmountRaw: 1000n, maxSlippageBps: 100, quotedAt: 1_000 },
      { tool: "fly", action: { fromChainId: 4663, toChainId: 4663, fromToken: { address: sell, chainId: 4663 }, toToken: { address: buy, chainId: 4663 }, fromAmount: "1000", fromAddress: wallet, toAddress: wallet }, estimate: { approvalAddress: D.lifiDiamond, fromAmount: "1000", toAmount: "950", toAmountMin: "941" }, transactionRequest: { from: wallet, to: D.lifiDiamond, data: calldata(), value: "0" } },
      { allowedNestedTargets: new Set(D.approvedNestedRoutes.map((route) => route.target.toLowerCase())), allowedNestedSelectors: new Set(D.approvedNestedRoutes.map((route) => route.selector.toLowerCase())) },
    );
    expect(result).toMatchObject({ minimumOutputRaw: 941n, request: { sellToken: sell, buyToken: buy } });
  });
});
