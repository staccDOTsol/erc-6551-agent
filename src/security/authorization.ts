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

export function assertSignerOwnsNft(owner: string, signer: string): void {
  if (owner.toLowerCase() !== signer.toLowerCase()) {
    throw new Error("Dedicated signer is not the current NFT owner.");
  }
}

export function assertWriteMode(mode: "readonly" | "write"): void {
  if (mode !== "write") throw new Error("Transaction execution is disabled in read-only mode.");
}
