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

import { encodeFunctionData, getAddress, type Address, type PublicClient } from "viem";
import { ccff00AccountAbi } from "../../adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../adapters/ccff00/deployment.js";
import { resolveNeonWallet, type NeonWallet } from "../../adapters/ccff00/wallet.js";
import type { AuthorizedWallet, ControllerContext, ExecutionEnvelope, SimulatedExecution, ValidatedCapabilityCall, WalletDriver, WalletReference } from "../types.js";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
type Resolver = (client: PublicClient, tokenId: bigint) => Promise<NeonWallet>;

export class Ccff00WalletDriver implements WalletDriver {
  readonly type = "ccff00-erc6551" as const;
  constructor(readonly client: PublicClient, private readonly resolver: Resolver = resolveNeonWallet) {}

  async resolve(reference: WalletReference, controller: ControllerContext): Promise<AuthorizedWallet> {
    if (reference.type !== this.type || reference.tokenId === undefined) throw new Error("CCFF00 token ID is required.");
    if (reference.chainId !== D.chainId) throw new Error(`Chain mismatch: expected ${D.chainId}.`);
    const neon = await this.resolver(this.client, reference.tokenId);
    return {
      type: this.type,
      chainId: D.chainId,
      address: neon.canonicalTba,
      controller: neon.owner,
      currentOwner: neon.owner,
      submissionMode: controller.mode,
      simulationTarget: neon.canonicalTba,
      metadata: { ...neon },
    };
  }

  async verifyAuthorization(wallet: AuthorizedWallet, controller: ControllerContext): Promise<void> {
    const tokenId = wallet.metadata?.tokenId;
    if (typeof tokenId !== "bigint") throw new Error("CCFF00 wallet token ID is unavailable.");
    const current = await this.resolver(this.client, tokenId);
    if (!same(current.owner, controller.address)) throw new Error("Controller is not the current NFT owner.");
    if (!same(current.canonicalTba, wallet.address)) throw new Error("Canonical CCFF00 TBA changed during authorization.");
  }

  buildExecutionEnvelope(wallet: AuthorizedWallet, call: ValidatedCapabilityCall): ExecutionEnvelope {
    const args = [call.target, call.value, call.calldata, D.operation] as const;
    const calldata = encodeFunctionData({ abi: ccff00AccountAbi, functionName: "execute", args });
    const contractRequest = { address: wallet.address, abi: ccff00AccountAbi, functionName: "execute" as const, args, account: wallet.controller };
    return { wallet, from: wallet.controller, to: wallet.address, value: 0n, calldata, simulationTarget: wallet.address, contractRequest };
  }

  async simulate(publicClient: PublicClient, envelope: ExecutionEnvelope): Promise<SimulatedExecution> {
    const simulation = await publicClient.simulateContract(envelope.contractRequest as never);
    const estimatedGas = await publicClient.estimateContractGas(simulation.request as never);
    return { envelope, request: simulation.request as Record<string, unknown>, estimatedGas, result: simulation.result };
  }

  async submit(walletClient: Parameters<WalletDriver["submit"]>[0], controller: ControllerContext, simulation: SimulatedExecution) {
    if (controller.mode !== "agent-controlled" || !controller.signer) throw new Error("External signature is required for this wallet.");
    if (!same(controller.signer.address, simulation.envelope.wallet.controller)) throw new Error("Signer is not authorized for this wallet.");
    return walletClient.writeContract({ ...simulation.request, account: controller.signer } as never);
  }
}
