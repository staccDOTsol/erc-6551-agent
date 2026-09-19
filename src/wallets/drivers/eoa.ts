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

import { encodeFunctionData, getAddress, type PublicClient } from "viem";
import type { AuthorizedWallet, ControllerContext, ExecutionEnvelope, SimulatedExecution, ValidatedCapabilityCall, WalletDriver, WalletReference } from "../types.js";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class EoaWalletDriver implements WalletDriver {
  readonly type = "eoa" as const;
  constructor(readonly client: PublicClient) {}

  async resolve(reference: WalletReference, controller: ControllerContext): Promise<AuthorizedWallet> {
    if (reference.type !== this.type || !reference.address) throw new Error("EOA address is required.");
    if (await this.client.getChainId?.() !== undefined) {
      const chainId = await this.client.getChainId();
      if (chainId !== reference.chainId) throw new Error(`Chain mismatch: expected ${reference.chainId}.`);
    }
    const address = getAddress(reference.address);
    if (!same(address, controller.address)) throw new Error("Controller does not match the selected EOA.");
    return { type: this.type, chainId: reference.chainId, address, controller: address, currentOwner: address, submissionMode: controller.mode, simulationTarget: address };
  }

  async verifyAuthorization(wallet: AuthorizedWallet, controller: ControllerContext): Promise<void> {
    if (!same(wallet.address, controller.address)) throw new Error("Controller is not authorized for this wallet.");
    if (controller.mode === "agent-controlled" && (!controller.signer || !same(controller.signer.address, wallet.address))) throw new Error("Signer is not authorized for this wallet.");
  }

  buildExecutionEnvelope(wallet: AuthorizedWallet, call: ValidatedCapabilityCall): ExecutionEnvelope {
    const contractRequest = { ...call.contractRequest, account: wallet.address };
    return { wallet, from: wallet.address, to: call.target, value: call.value, calldata: call.calldata, simulationTarget: call.target, contractRequest };
  }

  async simulate(publicClient: PublicClient, envelope: ExecutionEnvelope): Promise<SimulatedExecution> {
    if ((envelope.contractRequest as { raw?: boolean }).raw) {
      const request = { account: envelope.from, to: envelope.to, data: envelope.calldata, value: envelope.value };
      const result = await publicClient.call(request);
      const estimatedGas = await publicClient.estimateGas(request);
      return { envelope, request, estimatedGas, result: result.data };
    }
    const simulation = await publicClient.simulateContract(envelope.contractRequest as never);
    const estimatedGas = await publicClient.estimateContractGas(simulation.request as never);
    return { envelope, request: simulation.request as Record<string, unknown>, estimatedGas, result: simulation.result };
  }

  async submit(walletClient: Parameters<WalletDriver["submit"]>[0], controller: ControllerContext, simulation: SimulatedExecution) {
    if (controller.mode !== "agent-controlled" || !controller.signer) throw new Error("External signature is required for this wallet.");
    await this.verifyAuthorization(simulation.envelope.wallet, controller);
    if ((simulation.envelope.contractRequest as { raw?: boolean }).raw) return walletClient.sendTransaction({ ...simulation.request, account: controller.signer } as never);
    return walletClient.writeContract({ ...simulation.request, account: controller.signer } as never);
  }
}
