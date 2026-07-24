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

import type { Hash } from "viem";

interface SimulatingClient {
  simulateContract(request: unknown): Promise<{ request: unknown }>;
  estimateContractGas(request: unknown): Promise<bigint>;
}
interface WritingClient { writeContract(request: unknown): Promise<Hash> }

export async function simulateEstimateSend(
  publicClient: SimulatingClient,
  walletClient: WritingClient,
  request: unknown,
): Promise<{ transactionHash: Hash; estimatedGas: bigint }> {
  const simulation = await publicClient.simulateContract(request);
  const estimatedGas = await publicClient.estimateContractGas(simulation.request);
  const transactionHash = await walletClient.writeContract(simulation.request);
  return { transactionHash, estimatedGas };
}
