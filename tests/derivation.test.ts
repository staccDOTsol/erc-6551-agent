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

import { describe, expect, it } from "vitest";
import { deriveDeterministicCloneAddress } from "../src/core/erc6551.js";
import { STONKBROKERS_DEPLOYMENT } from "../src/adapters/stonkbrokers/deployment.js";

describe("deterministic ERC-6551 clone derivation", () => {
  it("independently derives the known token 4444 account", () => {
    const result = deriveDeterministicCloneAddress({
      registry: STONKBROKERS_DEPLOYMENT.registry,
      implementation: STONKBROKERS_DEPLOYMENT.accountImplementation,
      salt: STONKBROKERS_DEPLOYMENT.accountSalt,
      chainId: 4663n,
      tokenContract: STONKBROKERS_DEPLOYMENT.nft,
      tokenId: 4444n,
    });
    expect(result.account).toBe("0x40Cf93Fc818e0Fc122F949fE71a629E77525FC6B");
    expect(result.finalSalt).toBe("0xc44c69333a7bd9179bc7632c41390c99ab33bad87ddc8bcebb1bee52d5f5d9bc");
  });
});
