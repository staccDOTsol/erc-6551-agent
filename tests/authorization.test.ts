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
import { assertSignerOwnsNft } from "../src/security/authorization.js";

const owner = "0xb668382cF44038a3E8140E789060F6A809787CDa";

describe("write authorization", () => {
  it("accepts only the current NFT owner signer", () => {
    expect(() => assertSignerOwnsNft(owner, owner.toLowerCase())).not.toThrow();
  });

  it("rejects a different signer", () => {
    expect(() => assertSignerOwnsNft(owner, "0x1111111111111111111111111111111111111111")).toThrow(/owner/i);
  });
});
