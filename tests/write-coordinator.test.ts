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
import { SerializedWriteCoordinator } from "../src/state/write-coordinator.js";

describe("serialized write coordinator", () => {
  it("runs concurrent signer writes one at a time", async () => {
    const coordinator = new SerializedWriteCoordinator();
    let active = 0;
    let maximum = 0;
    const job = () => coordinator.run(async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
    });
    await Promise.all([job(), job(), job()]);
    expect(maximum).toBe(1);
  });

  it("continues after a failed write", async () => {
    const coordinator = new SerializedWriteCoordinator();
    await expect(coordinator.run(async () => { throw new Error("failed"); })).rejects.toThrow("failed");
    await expect(coordinator.run(async () => 42)).resolves.toBe(42);
  });
});
