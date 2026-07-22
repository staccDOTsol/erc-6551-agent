export const stonkNftAbi = [
  { type: "function", name: "ownerOf", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "tokenWallet", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "predictWallet", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "registry", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "accountImplementation", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "ACCOUNT_SALT", inputs: [], outputs: [{ type: "bytes32" }], stateMutability: "view" },
  { type: "function", name: "stockTokenCount", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "stockTokenAt", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "fundedToken", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "initialWalletGrant", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;

export const registryAbi = [
  { type: "function", name: "account", inputs: [{ type: "address" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "createAccount", inputs: [{ type: "address" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "nonpayable" },
] as const;

export const stonkAccountAbi = [
  { type: "function", name: "chainId", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "tokenContract", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "tokenId", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "executeCall", inputs: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }], outputs: [{ type: "bytes" }], stateMutability: "payable" },
] as const;

export const erc20Abi = [
  { type: "function", name: "symbol", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "decimals", inputs: [], outputs: [{ type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
] as const;

const swapDataComponents = [
  { name: "callTo", type: "address" },
  { name: "approveTo", type: "address" },
  { name: "sendingAssetId", type: "address" },
  { name: "receivingAssetId", type: "address" },
  { name: "fromAmount", type: "uint256" },
  { name: "callData", type: "bytes" },
  { name: "requiresDeposit", type: "bool" },
] as const;

export const lifiSwapAbi = [{
  type: "function",
  name: "swapTokensMultipleV3ERC20ToERC20",
  stateMutability: "nonpayable",
  inputs: [
    { name: "transactionId", type: "bytes32" },
    { name: "integrator", type: "string" },
    { name: "referrer", type: "string" },
    { name: "receiver", type: "address" },
    { name: "minAmountOut", type: "uint256" },
    { name: "swapData", type: "tuple[]", components: swapDataComponents },
  ],
  outputs: [],
}] as const;

export const diamondLoupeAbi = [{
  type: "function", name: "facetAddress", stateMutability: "view",
  inputs: [{ name: "functionSelector", type: "bytes4" }], outputs: [{ name: "facetAddress", type: "address" }],
}] as const;

export const feeForwarderAbi = [{
  type: "function", name: "forwardERC20Fees", stateMutability: "nonpayable",
  inputs: [
    { name: "token", type: "address" },
    { name: "distributions", type: "tuple[]", components: [{ name: "recipient", type: "address" }, { name: "amount", type: "uint256" }] },
  ],
  outputs: [],
}] as const;

export const flyDexAggregatorAbi = [{
  type: "function", name: "swapWithBackendSignature", stateMutability: "payable",
  inputs: [{ name: "swapArgs", type: "bytes" }], outputs: [{ name: "amountOut", type: "uint256" }],
}] as const;
