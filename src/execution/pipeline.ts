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

import type { PublicClient, WalletClient } from "viem";
import type { ControllerContext, ExecutionEnvelope, SimulatedExecution, WalletDriver } from "../wallets/types.js";
import type { ValidatedCapabilityOperation } from "../capabilities/types.js";

export class WalletExecutionPipeline {
  constructor(readonly publicClient: PublicClient) {}

  prepare(driver: WalletDriver, operation: ValidatedCapabilityOperation): ExecutionEnvelope {
    return driver.buildExecutionEnvelope(operation.wallet, operation.call);
  }

  simulate(driver: WalletDriver, envelope: ExecutionEnvelope): Promise<SimulatedExecution> {
    return driver.simulate(this.publicClient, envelope);
  }

  async submit(driver: WalletDriver, walletClient: WalletClient, controller: ControllerContext, simulation: SimulatedExecution) {
    await driver.verifyAuthorization(simulation.envelope.wallet, controller);
    return driver.submit(walletClient, controller, simulation);
  }
}
