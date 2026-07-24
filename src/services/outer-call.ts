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

import { encodeFunctionData, type Address, type Hex } from "viem";
import { erc20Abi, stonkAccountAbi } from "../adapters/stonkbrokers/abis.js";

export function encodeApproval(spender: Address, amount: bigint): Hex {
  return encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] });
}

export function outerExecuteRequest(input: { tba: Address; owner: Address; target: Address; value?: bigint; calldata: Hex }) {
  return { address: input.tba, abi: stonkAccountAbi, functionName: "executeCall" as const, args: [input.target, input.value ?? 0n, input.calldata] as const, account: input.owner };
}
