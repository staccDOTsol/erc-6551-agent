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

import type { AuthorizedWallet, ValidatedCapabilityCall } from "../wallets/types.js";

export interface ValidatedCapabilityOperation<Result = unknown> {
  capability: string;
  wallet: AuthorizedWallet;
  call: ValidatedCapabilityCall;
  intent: Record<string, unknown>;
  verify?: () => Promise<Result>;
}

export interface WalletCapability<Input, Prepared, Result> {
  readonly id: string;
  prepare(input: Input): Promise<Prepared>;
  simulate(operationId: string): Promise<unknown>;
  execute(operationId: string): Promise<Result>;
}
