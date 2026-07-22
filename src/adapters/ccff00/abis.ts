export { erc20Abi } from "../../core/erc20.js";
export { registryAbi, lifiSwapAbi, diamondLoupeAbi, feeForwarderAbi, flyDexAggregatorAbi } from "../stonkbrokers/abis.js";

export const ccff00NftAbi = [
  { type: "function", name: "ownerOf", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "getTokenBoundAccount", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Registry", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Implementation", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Salt", inputs: [], outputs: [{ type: "bytes32" }], stateMutability: "view" },
  { type: "function", name: "accountChainId", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "tradingActivated", inputs: [], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "totalSupply", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;

export const ccff00TokenAbi = [
  { type: "function", name: "symbol", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "decimals", inputs: [], outputs: [{ type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
  { type: "function", name: "tradingEnabled", inputs: [], outputs: [{ type: "bool" }], stateMutability: "view" },
] as const;

export const ccff00AccountAbi = [
  { type: "function", name: "execute", inputs: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }, { name: "operation", type: "uint8" }], outputs: [{ type: "bytes" }], stateMutability: "payable" },
  { type: "function", name: "token", inputs: [], outputs: [{ type: "uint256" }, { type: "address" }, { type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "state", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;
