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

import {
  concatHex,
  encodeAbiParameters,
  getContractAddress,
  keccak256,
  type Address,
  type Hex,
} from "viem";

export interface DeterministicCloneInput {
  registry: Address;
  implementation: Address;
  salt: Hex;
  chainId: bigint;
  tokenContract: Address;
  tokenId: bigint;
}

export function minimalProxyRuntime(implementation: Address): Hex {
  return concatHex(["0x363d3d373d3d3d363d73", implementation, "0x5af43d82803e903d91602b57fd5bf3"]);
}

/** ERC-6551 v0.3.1 account creation code used by the canonical registry. */
export function standardAccountCreationCode(input: Omit<DeterministicCloneInput, "registry">): Hex {
  return concatHex([
    "0x3d60ad80600a3d3981f3",
    "0x363d3d373d3d3d363d73",
    input.implementation,
    "0x5af43d82803e903d91602b57fd5bf3",
    input.salt,
    `0x${input.chainId.toString(16).padStart(64, "0")}` as Hex,
    `0x${input.tokenContract.slice(2).padStart(64, "0")}` as Hex,
    `0x${input.tokenId.toString(16).padStart(64, "0")}` as Hex,
  ]);
}

export function standardAccountRuntime(input: Omit<DeterministicCloneInput, "registry">): Hex {
  return `0x${standardAccountCreationCode(input).slice(22)}` as Hex;
}

export function deriveStandardErc6551Account(input: DeterministicCloneInput): {
  account: Address;
  initCodeHash: Hex;
} {
  const bytecode = standardAccountCreationCode(input);
  return {
    account: getContractAddress({ opcode: "CREATE2", from: input.registry, salt: input.salt, bytecode }),
    initCodeHash: keccak256(bytecode),
  };
}

export function deriveDeterministicCloneAddress(input: DeterministicCloneInput): {
  account: Address;
  finalSalt: Hex;
  initCodeHash: Hex;
} {
  const finalSalt = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }],
      [input.salt, input.chainId, input.tokenContract, input.tokenId],
    ),
  );
  const initCode = concatHex([
    "0x3d602d80600a3d3981f3",
    "0x363d3d373d3d3d363d73",
    input.implementation,
    "0x5af43d82803e903d91602b57fd5bf3",
  ]);
  return {
    account: getContractAddress({ opcode: "CREATE2", from: input.registry, salt: finalSalt, bytecode: initCode }),
    finalSalt,
    initCodeHash: keccak256(initCode),
  };
}
