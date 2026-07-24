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

export function approvalPlan(currentAllowance: bigint, requiredAmount: bigint): bigint[] {
  if (requiredAmount <= 0n) throw new Error("Required approval must be positive.");
  if (currentAllowance === requiredAmount) return [];
  if (currentAllowance === 0n) return [requiredAmount];
  return [0n, requiredAmount];
}

export function verifyTradeBalanceChanges(input: {
  sellBefore: bigint;
  sellAfter: bigint;
  buyBefore: bigint;
  buyAfter: bigint;
  input: bigint;
  minimumOutput: bigint;
  residualAllowance: bigint;
}): { soldRaw: bigint; boughtRaw: bigint } {
  const soldRaw = input.sellBefore - input.sellAfter;
  const boughtRaw = input.buyAfter - input.buyBefore;
  if (soldRaw !== input.input) throw new Error("Source balance did not decrease by the exact input.");
  if (boughtRaw < input.minimumOutput) throw new Error("Output balance increase is below the quoted minimum.");
  if (input.residualAllowance !== 0n) throw new Error("Unsafe residual allowance remains after the swap.");
  return { soldRaw, boughtRaw };
}
