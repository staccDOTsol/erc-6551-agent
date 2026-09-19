/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { getAddress } from "viem";
import type { MintProfile } from "./types.js";

export class MintProfileRegistry {
  private readonly profiles = new Map<string, MintProfile>();
  constructor(profiles: readonly MintProfile[] = []) {
    for (const profile of profiles) {
      if (this.profiles.has(profile.id)) throw new Error(`Duplicate mint profile: ${profile.id}`);
      if (profile.immutableImplementation !== true || profile.onchainRulesEnforced !== true) throw new Error(`Unsafe mint profile ${profile.id}: immutable implementation and onchain rule enforcement are required.`);
      if (profile.deploymentKind !== "immutable-runtime") throw new Error(`Unsafe mint profile ${profile.id}: proxy deployments are unsupported.`);
      for (const rule of ["price", "phase", "quantity", "wallet-limit", "recipient"] as const) if (!profile.enforcedRules.includes(rule)) throw new Error(`Unsafe mint profile ${profile.id}: missing onchain ${rule} enforcement.`);
      if (profile.profile === "merkle-allowlist" && !profile.merkleRoot) throw new Error(`Unsafe mint profile ${profile.id}: Merkle root is required.`);
      if (profile.profile === "signed-authorization" && !profile.authorizationSigner) throw new Error(`Unsafe mint profile ${profile.id}: authorization signer is required.`);
      if (profile.profile === "gtd-fcfs" && !profile.merkleRoot) throw new Error(`Unsafe mint profile ${profile.id}: GTD Merkle eligibility authority is required.`);
      if (profile.profile === "queue-gated" && !profile.requiresQueue) throw new Error(`Unsafe mint profile ${profile.id}: queue verification is required.`);
      if (profile.profile === "public-payable" && profile.method !== "publicMint") throw new Error(`Unsafe mint profile ${profile.id}: public method mismatch.`);
      if ((profile.profile === "merkle-allowlist" || profile.profile === "gtd-fcfs") && profile.method !== "allowlistMint") throw new Error(`Unsafe mint profile ${profile.id}: allowlist method mismatch.`);
      if (profile.profile === "gtd-fcfs" && profile.fcfsMethod !== "publicMint") throw new Error(`Unsafe mint profile ${profile.id}: FCFS method mismatch.`);
      if (profile.profile === "gtd-fcfs" && (profile.gtdEndTime === undefined || !(profile.startTime < profile.gtdEndTime && profile.gtdEndTime <= profile.endTime))) throw new Error(`Unsafe mint profile ${profile.id}: valid GTD/FCFS boundary requires startTime < gtdEndTime <= endTime.`);
      if (profile.profile === "signed-authorization" && profile.method !== "authorizedMint") throw new Error(`Unsafe mint profile ${profile.id}: authorization method mismatch.`);
      if (profile.profile === "queue-gated" && profile.method !== "queueMint") throw new Error(`Unsafe mint profile ${profile.id}: queue method mismatch.`);
      if (["merkle-allowlist", "signed-authorization", "gtd-fcfs", "queue-gated"].includes(profile.profile) && !profile.enforcedRules.includes("eligibility")) throw new Error(`Unsafe mint profile ${profile.id}: missing onchain eligibility enforcement.`);
      if (profile.standard === "ERC-1155" && profile.erc1155EventMode !== "single") throw new Error(`Unsafe mint profile ${profile.id}: ERC-1155 TransferSingle mode is required.`);
      this.profiles.set(profile.id, { ...profile, collection: getAddress(profile.collection), mintTarget: getAddress(profile.mintTarget) });
    }
  }
  list(): MintProfile[] { return [...this.profiles.values()]; }
  get(id: string): MintProfile | undefined { return this.profiles.get(id); }
  require(id: string, chainId: number, collection: string, mintTarget: string): MintProfile {
    const profile = this.profiles.get(id);
    if (!profile) throw new Error("unsupported_rule_profile: no registered mint profile matches this request.");
    if (chainId !== profile.chainId || getAddress(collection) !== profile.collection || getAddress(mintTarget) !== profile.mintTarget) throw new Error("Mint profile identity does not match chain, collection, or mint target.");
    return profile;
  }
}
