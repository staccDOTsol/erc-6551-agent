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
import { deriveStandardErc6551Account, standardAccountRuntime } from "../../src/core/erc6551.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

describe("CCFF00 canonical ERC-6551 account", () => {
  it("independently derives the proven Neon #9751 account", () => {
    const input = { registry: D.registry, implementation: D.accountImplementation, salt: D.accountSalt, chainId: 4663n, tokenContract: D.nft, tokenId: 9751n };
    expect(deriveStandardErc6551Account(input).account).toBe("0x8c45E9b39B2964C039FC9CA1FA211987D8402404");
    expect((standardAccountRuntime(input).length - 2) / 2).toBe(173);
  });

  it("binds runtime and address to the NFT token ID", () => {
    const base = { registry: D.registry, implementation: D.accountImplementation, salt: D.accountSalt, chainId: 4663n, tokenContract: D.nft };
    expect(deriveStandardErc6551Account({ ...base, tokenId: 9751n }).account).not.toBe(deriveStandardErc6551Account({ ...base, tokenId: 9752n }).account);
    expect(standardAccountRuntime({ ...base, tokenId: 9751n })).not.toBe(standardAccountRuntime({ ...base, tokenId: 9752n }));
  });
});
