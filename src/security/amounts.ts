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

export function parseRawAmount(value: string, maximum: bigint): bigint {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error("Amount must be a positive digits-only raw-unit string without leading zeroes.");
  }
  const amount = BigInt(value);
  if (amount > maximum) throw new Error("Amount exceeds the configured raw-unit maximum.");
  return amount;
}

export function parseRawLimit(value: string): bigint {
  if (!/^[1-9]\d*$/.test(value)) throw new Error("Raw-unit limit must be a positive digits-only string.");
  return BigInt(value);
}
