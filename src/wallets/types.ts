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

import type { Account, Address, Hash, Hex, PublicClient, WalletClient } from "viem";

export type WalletType = "eoa" | "ccff00-erc6551";
export type SubmissionMode = "external-signature" | "agent-controlled";

export interface WalletReference {
  type: WalletType;
  chainId: number;
  address?: Address;
  tokenId?: bigint;
}

export interface ControllerContext {
  address: Address;
  mode: SubmissionMode;
  signer?: Account;
}

export interface AuthorizedWallet {
  type: WalletType;
  chainId: number;
  address: Address;
  controller: Address;
  currentOwner: Address;
  submissionMode: SubmissionMode;
  simulationTarget: Address;
  metadata?: Record<string, unknown>;
}

export interface ValidatedCapabilityCall {
  target: Address;
  value: bigint;
  calldata: Hex;
  contractRequest: Record<string, unknown>;
}

export interface ExecutionEnvelope {
  wallet: AuthorizedWallet;
  from: Address;
  to: Address;
  value: bigint;
  calldata: Hex;
  simulationTarget: Address;
  contractRequest: Record<string, unknown>;
}

export interface SimulatedExecution {
  envelope: ExecutionEnvelope;
  request: Record<string, unknown>;
  estimatedGas: bigint;
  result?: unknown;
}

export interface WalletDriver {
  readonly type: WalletType;
  resolve(reference: WalletReference, controller: ControllerContext): Promise<AuthorizedWallet>;
  verifyAuthorization(wallet: AuthorizedWallet, controller: ControllerContext): Promise<void>;
  buildExecutionEnvelope(wallet: AuthorizedWallet, call: ValidatedCapabilityCall): ExecutionEnvelope;
  simulate(publicClient: PublicClient, envelope: ExecutionEnvelope): Promise<SimulatedExecution>;
  submit(walletClient: WalletClient, controller: ControllerContext, simulation: SimulatedExecution): Promise<Hash>;
}
