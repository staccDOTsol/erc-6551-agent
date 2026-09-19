/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from "vitest";
import { encodePacked, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MintProfileRegistry } from "../../src/integrations/mint/registry.js";
import { mintAuthorizationMessage, validateMintRules } from "../../src/integrations/mint/rules.js";
import type { MintProfile, MintRuleInput } from "../../src/integrations/mint/types.js";

const COLLECTION = "0x1111111111111111111111111111111111111111";
const TARGET = "0x2222222222222222222222222222222222222222";
const WALLET = "0x3333333333333333333333333333333333333333";
const PARENT = "0x4444444444444444444444444444444444444444";
const RECIPIENT = WALLET;
const HASH = `0x${"ab".repeat(32)}` as const;
const NOW = 1_800_000_000;

function profile(overrides: Partial<MintProfile> = {}): MintProfile {
  return {
    id: "mock-public-v1", version: 1, chainId: 4663, collection: COLLECTION, collectionImplementationHash: HASH, mintTarget: TARGET, deploymentKind: "immutable-runtime",
    standard: "ERC-721", implementationHash: HASH, immutableImplementation: true, onchainRulesEnforced: true, enforcedRules: ["price", "phase", "quantity", "wallet-limit", "eligibility", "recipient"], profile: "public-payable", method: "publicMint",
    unitPriceRaw: "100", maxPerTransaction: "2", maxPerWallet: "3", startTime: NOW - 10, endTime: NOW + 10,
    recipientPolicy: "execution-wallet", automationAllowed: true, ...overrides,
  };
}

function client(overrides: Record<string, unknown> = {}) {
  return {
    getBlock: vi.fn().mockResolvedValue({ number: 100n, timestamp: BigInt(NOW), hash: HASH }),
    readContract: vi.fn(async ({ functionName }: any) => {
      if (functionName === "minted") return 0n;
      if (functionName === "mintedByHolder") return 0n;
      if (functionName === "salePhase") return 1n;
      if (functionName === "queueEligible") return true;
      if (functionName === "remainingSupply") return 100n;
      throw new Error(`unexpected ${functionName}`);
    }),
    ...overrides,
  };
}

const base: MintRuleInput = { walletType: "eoa", executionAddress: WALLET, authenticatedParent: PARENT, recipient: RECIPIENT, quantity: 1n, now: NOW, phase: "public", paymentRaw: 100n };

describe("third-party mint profiles and rules", () => {
  it("registers an exact chain/collection/target/version profile and rejects identity drift", () => {
    const registry = new MintProfileRegistry([profile()]);
    expect(registry.require("mock-public-v1", 4663, COLLECTION, TARGET).id).toBe("mock-public-v1");
    expect(() => registry.require("missing", 4663, COLLECTION, TARGET)).toThrow(/unsupported_rule_profile/i);
    expect(() => registry.require("mock-public-v1", 4663, COLLECTION, WALLET)).toThrow(/profile identity/i);
    expect(() => new MintProfileRegistry([{ ...profile(), immutableImplementation: false as never }])).toThrow(/unsafe mint profile/i);
    expect(() => new MintProfileRegistry([profile({ profile: "gtd-fcfs", method: "allowlistMint" })])).toThrow(/eligibility authority/i);
    expect(() => new MintProfileRegistry([profile({ profile: "gtd-fcfs", method: "allowlistMint", fcfsMethod: "publicMint", merkleRoot: HASH })])).toThrow(/gtdEndTime|boundary/i);
    expect(() => new MintProfileRegistry([profile({ profile: "gtd-fcfs", method: "allowlistMint", fcfsMethod: "publicMint", merkleRoot: HASH, gtdEndTime: NOW - 20 })])).toThrow(/boundary/i);
    expect(() => new MintProfileRegistry([profile({ profile: "gtd-fcfs", method: "allowlistMint", fcfsMethod: "publicMint", merkleRoot: HASH, gtdEndTime: NOW + 20 })])).toThrow(/boundary/i);
  });

  it("accepts a legitimate public payable mint and rejects wrong price, recipient, timing, and quantity", async () => {
    await expect(validateMintRules(client() as never, profile(), base)).resolves.toMatchObject({ totalPaymentRaw: 100n, eligibilityAddress: WALLET });
    await expect(validateMintRules(client() as never, profile(), { ...base, paymentRaw: 99n })).rejects.toThrow(/wrong price/i);
    await expect(validateMintRules(client() as never, profile(), { ...base, recipient: PARENT })).rejects.toThrow(/recipient/i);
    await expect(validateMintRules(client({ getBlock: vi.fn().mockResolvedValue({ number: 100n, timestamp: BigInt(NOW - 100), hash: HASH }) }) as never, profile(), base)).rejects.toThrow(/phase_closed/i);
    await expect(validateMintRules(client() as never, profile(), { ...base, quantity: 3n, paymentRaw: 300n })).rejects.toThrow(/quantity/i);
    await expect(validateMintRules(client() as never, profile({ maxPerTransaction: ((1n << 256n) + 1n).toString() }), { ...base, quantity: (1n << 256n) + 1n, paymentRaw: (1n << 256n) + 1n })).rejects.toThrow(/uint256/i);
  });

  it("rejects a permissive contract when policy wallet limits would be exceeded", async () => {
    const mock = client({ readContract: vi.fn(async ({ functionName }: any) => functionName === "minted" ? 3n : functionName === "remainingSupply" ? 100n : 0n) });
    await expect(validateMintRules(mock as never, profile(), base)).rejects.toThrow(/per-wallet limit/i);
  });

  it("validates Merkle allocation for the selected execution wallet and rejects a parent proof for Square", async () => {
    const allocation = 2n;
    const leaf = keccak256(encodePacked(["address", "uint256"], [WALLET, allocation]));
    const merkle = profile({ profile: "merkle-allowlist", method: "allowlistMint", merkleRoot: leaf });
    await expect(validateMintRules(client() as never, merkle, { ...base, walletType: "ccff00-erc6551", allocation, proof: [] })).resolves.toMatchObject({ allocation: 2n });
    const parentLeaf = keccak256(encodePacked(["address", "uint256"], [PARENT, allocation]));
    await expect(validateMintRules(client() as never, { ...merkle, merkleRoot: parentLeaf }, { ...base, walletType: "ccff00-erc6551", allocation, proof: [] })).rejects.toThrow(/eligibility_unverified/i);
    await expect(validateMintRules(client() as never, merkle, { ...base, walletType: "ccff00-erc6551", allocation: 1n, proof: [] })).rejects.toThrow(/eligibility_unverified/i);
  });

  it("enforces parent-only and qualifying-Square profile modes", async () => {
    await expect(validateMintRules(client() as never, profile({ eligibleWalletMode: "parent" }), { ...base, walletType: "ccff00-erc6551" })).rejects.toThrow(/parent-wallet only/i);
    await expect(validateMintRules(client() as never, profile({ eligibleWalletMode: "square" }), base)).rejects.toThrow(/qualifying Square/i);
    await expect(validateMintRules(client() as never, profile({ eligibleWalletMode: "square" }), { ...base, walletType: "ccff00-erc6551" })).resolves.toBeTruthy();
  });

  it("validates signed authorization and rejects wrong or expired authorization", async () => {
    const account = privateKeyToAccount(`0x${"11".repeat(32)}`);
    const deadline = NOW + 60;
    const nonce = `0x${"22".repeat(32)}` as const;
    const signed = profile({ profile: "signed-authorization", method: "authorizedMint", authorizationSigner: account.address });
    const message = mintAuthorizationMessage(signed, { eligibilityAddress: WALLET, recipient: WALLET, quantity: 1n, allocation: 2n, deadline, nonce });
    const signature = await account.signMessage({ message });
    await expect(validateMintRules(client() as never, signed, { ...base, allocation: 2n, authorization: { deadline, nonce, signature } })).resolves.toMatchObject({ allocation: 2n });
    await expect(validateMintRules(client() as never, signed, { ...base, allocation: 2n, authorization: { deadline: NOW - 1, nonce, signature } })).rejects.toThrow(/expired/i);
    await expect(validateMintRules(client() as never, signed, { ...base, allocation: 2n, authorization: { deadline, nonce, signature: `0x${"00".repeat(65)}` } })).rejects.toThrow(/eligibility_unverified/i);
  });

  it("enforces GTD exhaustion, FCFS phase, shared holder limits, and independent allocations", async () => {
    const gtdLeaf = keccak256(encodePacked(["address", "uint256"], [WALLET, 2n]));
    const gtd = profile({ profile: "gtd-fcfs", method: "allowlistMint", fcfsMethod: "publicMint", gtdEndTime: NOW + 5, merkleRoot: gtdLeaf });
    const exhausted = client({ readContract: vi.fn(async ({ functionName }: any) => functionName === "minted" ? 2n : functionName === "remainingSupply" ? 100n : 0n) });
    await expect(validateMintRules(exhausted as never, gtd, { ...base, phase: "gtd", allocation: 2n, proof: [], paymentRaw: 100n })).rejects.toThrow(/allocation_exhausted/i);
    await expect(validateMintRules(client() as never, { ...gtd, startTime: NOW + 1 }, { ...base, phase: "fcfs" })).rejects.toThrow(/phase_closed/i);
    const boundaryClient = client({ getBlock: vi.fn().mockResolvedValue({ number: 101n, timestamp: BigInt(gtd.gtdEndTime!), hash: HASH }) });
    await expect(validateMintRules(boundaryClient as never, gtd, { ...base, phase: "gtd", allocation: 2n, proof: [] })).rejects.toThrow(/phase_closed/i);
    await expect(validateMintRules(boundaryClient as never, gtd, { ...base, phase: "fcfs" })).resolves.toBeTruthy();

    const shared = profile({ sharedHolderLimit: "1" });
    const used = client({ readContract: vi.fn(async ({ functionName }: any) => functionName === "mintedByHolder" ? 1n : functionName === "remainingSupply" ? 100n : 0n) });
    await expect(validateMintRules(used as never, shared, base)).rejects.toThrow(/shared holder/i);
    await expect(validateMintRules(client() as never, profile({ sharedHolderLimit: undefined }), base)).resolves.toBeTruthy();
  });

  it("enforces official queue/verification and automation restrictions", async () => {
    const queued = profile({ profile: "queue-gated", requiresQueue: true });
    await expect(validateMintRules(client() as never, queued, { ...base })).rejects.toThrow(/queue|verification/i);
    const denied = client({ readContract: vi.fn(async ({ functionName }: any) => functionName === "queueEligible" ? false : functionName === "remainingSupply" ? 100n : 0n) });
    await expect(validateMintRules(denied as never, queued, { ...base, queueTicket: `0x${"33".repeat(32)}` })).rejects.toThrow(/eligibility_unverified/i);
    await expect(validateMintRules(client() as never, profile({ automationAllowed: false }), base)).rejects.toThrow(/automation prohibited/i);
  });
});
