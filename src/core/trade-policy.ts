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

import type { ValidatedTradeQuote } from "./adapter.js";

export function assertSafeQuoteRefresh(authorized: ValidatedTradeQuote, refreshed: ValidatedTradeQuote): void {
  if (refreshed.request.tba.toLowerCase() !== authorized.request.tba.toLowerCase() ||
      refreshed.request.sellToken.toLowerCase() !== authorized.request.sellToken.toLowerCase() ||
      refreshed.request.buyToken.toLowerCase() !== authorized.request.buyToken.toLowerCase() ||
      refreshed.request.sellAmountRaw !== authorized.request.sellAmountRaw) throw new Error("Refreshed quote changed the authorized trade request.");
  if (refreshed.routeFingerprint !== authorized.routeFingerprint) throw new Error("Refreshed quote changed the authorized route; request and authorize a new quote.");
  if (refreshed.minimumOutputRaw < authorized.minimumOutputRaw) throw new Error("Refreshed quote is worse than the authorized minimum output; request and authorize a new quote.");
}