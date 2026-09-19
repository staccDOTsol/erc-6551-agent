/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Address, Hex } from "viem";

export type MintRuleProfile = "public-payable" | "merkle-allowlist" | "signed-authorization" | "gtd-fcfs" | "queue-gated";
export type MintMethod = "publicMint" | "allowlistMint" | "authorizedMint" | "queueMint";
export type MintStandard = "ERC-721" | "ERC-1155";

export interface MintProfile {
  id: string;
  version: number;
  chainId: 4663;
  collection: Address;
  collectionImplementationHash: Hex;
  mintTarget: Address;
  deploymentKind: "immutable-runtime";
  standard: MintStandard;
  erc1155TokenId?: string;
  implementationHash: Hex;
  immutableImplementation: true;
  onchainRulesEnforced: true;
  enforcedRules: readonly ("price" | "phase" | "quantity" | "wallet-limit" | "eligibility" | "recipient")[];
  profile: MintRuleProfile;
  method: MintMethod;
  fcfsMethod?: "publicMint";
  erc1155EventMode?: "single";
  unitPriceRaw: string;
  maxPerTransaction: string;
  maxPerWallet: string;
  sharedHolderLimit?: string;
  startTime: number;
  endTime: number;
  gtdEndTime?: number;
  expectedSalePhase?: string;
  recipientPolicy: "execution-wallet";
  eligibleWalletMode?: "parent" | "square" | "either";
  automationAllowed: boolean;
  merkleRoot?: Hex;
  authorizationSigner?: Address;
  requiresQueue?: boolean;
  ruleSources?: readonly string[];
}

export interface MintAuthorization {
  deadline: number;
  nonce: Hex;
  signature: Hex;
}

export interface MintRuleInput {
  walletType: "eoa" | "ccff00-erc6551";
  executionAddress: Address;
  authenticatedParent: Address;
  recipient: Address;
  quantity: bigint;
  now: number;
  phase: string;
  paymentRaw: bigint;
  allocation?: bigint;
  proof?: readonly Hex[];
  authorization?: MintAuthorization;
  queueTicket?: Hex;
}

export interface ValidatedMintRules extends MintRuleInput {
  eligibilityAddress: Address;
  totalPaymentRaw: bigint;
  allocation?: bigint;
  snapshotBlockNumber?: bigint;
  snapshotBlockHash?: Hex;
}
