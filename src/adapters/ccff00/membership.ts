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

import type { Address, PublicClient } from "viem";
import { ccff00NftAbi } from "./abis.js";
import { CCFF00_DEPLOYMENT as D } from "./deployment.js";

export async function assertParentOwnsAnySquare(client: PublicClient, parent: Address): Promise<bigint> {
  const balance = await client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "balanceOf", args: [parent] });
  if (balance <= 0n) throw new Error("Parent wallet must currently own at least one CCFF00 Square.");
  return balance;
}