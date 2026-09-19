/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { concatHex, encodePacked, getAddress, keccak256, verifyMessage, type Address, type Hex, type PublicClient } from "viem";
import type { MintProfile, MintRuleInput, ValidatedMintRules } from "./types.js";

const mintRuleAbi = [
  { type: "function", name: "minted", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "mintedByHolder", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "salePhase", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "queueEligible", inputs: [{ type: "address" }, { type: "bytes32" }], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "remainingSupply", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;
const MAX_UINT256 = (1n << 256n) - 1n;

const positive = (value: string, label: string) => {
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${label} must be a positive raw-unit integer.`);
  const parsed = BigInt(value);
  if (parsed > MAX_UINT256) throw new Error(`${label} exceeds uint256.`);
  return parsed;
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function mintAuthorizationMessage(profile: MintProfile, input: { eligibilityAddress: Address; recipient: Address; quantity: bigint; allocation: bigint; deadline: number; nonce: Hex }): string {
  return ["HOODSTREET_MINT_AUTH_V1", profile.chainId, profile.id, profile.version, profile.collection, profile.mintTarget, input.eligibilityAddress, input.recipient, input.quantity, input.allocation, profile.unitPriceRaw, input.deadline, input.nonce].join("|");
}

function merkleLeaf(address: Address, allocation: bigint): Hex { return keccak256(encodePacked(["address", "uint256"], [address, allocation])); }
function verifyProof(leaf: Hex, proof: readonly Hex[], root: Hex): boolean {
  let current = leaf;
  for (const sibling of proof) {
    const [left, right] = current.toLowerCase() < sibling.toLowerCase() ? [current, sibling] : [sibling, current];
    current = keccak256(concatHex([left, right]));
  }
  return current.toLowerCase() === root.toLowerCase();
}

async function read(client: PublicClient, profile: MintProfile, functionName: "minted" | "mintedByHolder" | "salePhase" | "queueEligible" | "remainingSupply", args: readonly unknown[] = [], blockNumber?: bigint) {
  return client.readContract({ address: profile.mintTarget, abi: mintRuleAbi, functionName, args, ...(blockNumber === undefined ? {} : { blockNumber }) } as never) as Promise<unknown>;
}

export async function validateMintRules(client: PublicClient, profile: MintProfile, raw: MintRuleInput): Promise<ValidatedMintRules> {
  if (raw.proof && raw.proof.length > 64) throw new Error("Merkle proof exceeds the supported length.");
  const snapshot = await client.getBlock();
  if (!snapshot.hash) throw new Error("Mint rule snapshot block has no canonical hash.");
  const blockNumber = snapshot.number;
  const chainNow = Number(snapshot.timestamp);
  const now = Number.isSafeInteger(chainNow) && chainNow > 0 ? chainNow : raw.now;
  if (!profile.automationAllowed) throw new Error("Automation prohibited by the registered mint profile.");
  const executionAddress = getAddress(raw.executionAddress);
  const recipient = getAddress(raw.recipient);
  const authenticatedParent = getAddress(raw.authenticatedParent);
  if (profile.eligibleWalletMode === "parent" && raw.walletType !== "eoa") throw new Error("eligibility_unverified: this profile is parent-wallet only.");
  if (profile.eligibleWalletMode === "square" && raw.walletType !== "ccff00-erc6551") throw new Error("eligibility_unverified: this profile requires a qualifying Square wallet.");
  if (profile.recipientPolicy === "execution-wallet" && !same(recipient, executionAddress)) throw new Error("Wrong recipient: this mint profile requires the selected execution wallet.");
  if (raw.quantity <= 0n || raw.quantity > MAX_UINT256) throw new Error("Mint quantity exceeds uint256.");
  if (raw.quantity > positive(profile.maxPerTransaction, "maxPerTransaction")) throw new Error("Mint quantity exceeds the per-transaction limit.");
  const unitPrice = positive(profile.unitPriceRaw, "unitPriceRaw");
  const totalPaymentRaw = unitPrice * raw.quantity;
  if (totalPaymentRaw > MAX_UINT256) throw new Error("Total mint payment exceeds uint256.");
  if (raw.paymentRaw !== totalPaymentRaw) throw new Error("Wrong price for requested mint quantity.");

  const opens = raw.phase === "fcfs" && profile.gtdEndTime !== undefined ? profile.gtdEndTime : profile.startTime;
  const closes = raw.phase === "gtd" && profile.gtdEndTime !== undefined ? profile.gtdEndTime : profile.endTime;
  const closed = raw.phase === "gtd" ? now >= closes : now > closes;
  if (now < opens || closed) throw new Error("phase_closed: requested mint phase is not currently open.");
  if (profile.profile === "gtd-fcfs" && raw.phase !== "gtd" && raw.phase !== "fcfs") throw new Error("phase_closed: GTD/FCFS phase is required.");
  if (profile.expectedSalePhase !== undefined) {
    const phase = BigInt(await read(client, profile, "salePhase", [], blockNumber) as bigint);
    if (phase.toString() !== profile.expectedSalePhase) throw new Error("phase_closed: onchain sale phase changed.");
  }

  const minted = BigInt(await read(client, profile, "minted", [executionAddress], blockNumber) as bigint);
  if (minted + raw.quantity > positive(profile.maxPerWallet, "maxPerWallet")) throw new Error("Mint exceeds the per-wallet limit.");
  const remaining = BigInt(await read(client, profile, "remainingSupply", [], blockNumber) as bigint);
  if (remaining < raw.quantity) throw new Error("allocation_exhausted: collection has insufficient remaining supply.");
  if (profile.sharedHolderLimit !== undefined) {
    const sharedMinted = BigInt(await read(client, profile, "mintedByHolder", [authenticatedParent], blockNumber) as bigint);
    if (sharedMinted + raw.quantity > positive(profile.sharedHolderLimit, "sharedHolderLimit")) throw new Error("Mint exceeds the applicable shared holder/person limit.");
  }

  let allocation = raw.allocation;
  if (profile.merkleRoot && (profile.profile === "merkle-allowlist" || raw.phase === "gtd")) {
    if (allocation === undefined || !verifyProof(merkleLeaf(executionAddress, allocation), raw.proof ?? [], profile.merkleRoot)) throw new Error("eligibility_unverified: Merkle proof does not authorize the selected execution wallet.");
  }
  if (profile.profile === "gtd-fcfs" && raw.phase === "gtd") {
    if (allocation === undefined) throw new Error("eligibility_unverified: GTD allocation is required.");
    if (minted + raw.quantity > allocation) throw new Error("allocation_exhausted: GTD allocation is exhausted.");
  }
  if (profile.authorizationSigner && (profile.profile === "signed-authorization" || raw.phase === "gtd")) {
    if (!raw.authorization || allocation === undefined) throw new Error("eligibility_unverified: signed authorization is required.");
    if (raw.authorization.deadline < now) throw new Error("Signed mint authorization expired.");
    const message = mintAuthorizationMessage(profile, { eligibilityAddress: executionAddress, recipient, quantity: raw.quantity, allocation, deadline: raw.authorization.deadline, nonce: raw.authorization.nonce });
    let valid = false;
    try { valid = await verifyMessage({ address: profile.authorizationSigner, message, signature: raw.authorization.signature }); } catch { valid = false; }
    if (!valid) throw new Error("eligibility_unverified: signed authorization is invalid for the selected execution wallet.");
  }
  if (profile.requiresQueue) {
    if (!raw.queueTicket) throw new Error("Queue or official verification is required for this mint profile.");
    if (!(await read(client, profile, "queueEligible", [executionAddress, raw.queueTicket], blockNumber))) throw new Error("eligibility_unverified: queue ticket is not authorized.");
  }
  return { ...raw, now, executionAddress, authenticatedParent, recipient, eligibilityAddress: executionAddress, totalPaymentRaw, allocation, snapshotBlockNumber: blockNumber, snapshotBlockHash: snapshot.hash };
}
