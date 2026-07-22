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
