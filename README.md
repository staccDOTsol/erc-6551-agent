# ERC-6551 Agent

A reusable **Model Context Protocol (MCP) agent framework for ERC-6551 token-bound accounts**, with public adapters for [StonkBrokers](https://www.stonkbrokers.cash/) and CCFF00.

The framework separates generic MCP, state, authorization, and transaction controls from collection-specific contracts and policy. Future adapters—including other ERC-6551 collections—can implement the core interface without rewriting the MCP transport or safety machinery.

> **Mainnet software:** use a dedicated wallet with deliberately limited gas and assets. A signer can control a token-bound account only while that signer currently owns the binding NFT. Private keys are loaded from protected server-side environment variables and are never sent through MCP.

## What it does

For a StonkBroker token ID, the agent can:

1. Read the current NFT owner.
2. Resolve `tokenWallet(tokenId)` and `predictWallet(tokenId)`.
3. Query the custom registry and independently reproduce its deterministic clone address.
4. Require every account address to match.
5. Verify account bytecode and its chain, NFT contract, token ID, and dynamic owner.
6. Read the NFT-declared AAPL, AMZN, and NVDA balances.
7. Request an exact-input Robinhood Chain LI.FI/Fly quote.
8. Decode and validate the outer and complete nested route.
9. Simulate complete outer `executeCall(address,uint256,bytes)` operations.
10. In explicitly enabled write mode, make exact approvals, execute a swap, confirm it, and verify balances and residual allowance.
11. Optionally publish a server-generated confirmation through X API v2.

There is no dashboard and no generic contract-call or transaction-broadcast tool.

## Architecture

```text
src/
  core/                         Generic ERC-6551 interfaces and CREATE2 clone derivation
  mcp/                          Public MCP server and eight tool registrations
  adapters/
    stonkbrokers/               Live addresses, ABIs, derivation, assets, and Fly swap policy
    ccff00/                     Canonical-registry derivation, Neon wallet policy, and trading lock
  services/                     Outer calls, approvals, execution, receipts, and X
  security/                     Raw-unit validation and owner-signer authorization
  state/                        SQLite trade ledger and serialized write coordinator
  lib/                          Viem clients, JSON responses, and secret-safe logging
```

The first runtime is a single Node.js process:

- MCP over stdio or streamable HTTP
- SQLite WAL-backed persistent quote/trade ledger
- Process-level serialized signer write coordinator

The state and coordination boundaries are modular so a distributed runtime can replace them with Cloudflare Durable Objects later. Run only one write-mode process per signer with this MVP.

## Public MCP tools

Select an adapter with `AGENT_ADAPTER=stonkbrokers` or `AGENT_ADAPTER=ccff00`. Only that adapter's tool surface is registered.

| Tool | Purpose |
|---|---|
| `get_broker_wallet` | Resolve and independently verify the canonical TBA |
| `get_broker_assets` | Read native balance, funded token, initial grant, and stock assets |
| `get_stock_balances` | Read raw AAPL, AMZN, and NVDA balances |
| `get_trade_quote` | Request and fully validate one exact-input Fly route |
| `simulate_trade` | Simulate complete outer approval calls and swap when allowance permits |
| `execute_trade` | Authorized, idempotent approval/swap/receipt/balance workflow |
| `get_trade_status` | Read persisted steps, transaction, receipt, verification, and X state |
| `post_trade_to_x` | Post a confirmed trade with server-generated copy; no free-form text |

The CCFF00 adapter exposes `get_neon_wallet`, `get_neon_assets`, `get_neon_balances`, `get_neon_activity`, `get_neon_trade_quote`, `simulate_neon_trade`, `execute_neon_trade`, `get_neon_trade_status`, and `post_neon_trade_to_x`. CCFF00-involving quote, approval, simulation, and execution paths fail closed while the token's live `tradingEnabled()` is false.

## Runtime modes

### Read-only — safe default

```env
AGENT_MODE=readonly
```

No private key is required. Wallet, asset, balance, quote, and simulation tools work. Transaction execution and X posting are rejected.

### Write mode

```env
AGENT_MODE=write
AGENT_OWNER_PRIVATE_KEY=0x...
```

The key belongs to a **dedicated wallet that currently owns the requested adapter NFT**. Ownership, chain, account derivation, bytecode, balances, and allowance are revalidated immediately before every write.

The private key:

- stays server-side;
- is never an MCP argument or result;
- is never logged;
- is never returned as a signed transaction.

## Security model

The StonkBrokers adapter is pinned to Robinhood Chain mainnet `4663` and verifies the live NFT's registry, implementation, salt, stock count, and ordered stock-token inventory at startup. Any drift fails startup.

Swap policy is deliberately narrow:

- chain `4663` to `4663` only;
- ERC-20 to ERC-20 only;
- exact input only;
- NFT-declared AAPL, AMZN, and NVDA only;
- canonical TBA as sender and receiver;
- LI.FI route restricted to Fly;
- approved LI.FI diamond only;
- approved outer selector only;
- explicitly configured nested targets, spenders, and selectors only;
- zero native value;
- digits-only raw units;
- bounded per-token amounts and slippage;
- 30-second quote lifetime;
- no Permit2, unlimited approvals, arbitrary calldata, or fallback routes.

Different nonzero allowances are reset to zero before an exact approval. Every write is simulated and gas-estimated as the complete outer TBA call. Submitted hashes are persisted before receipt waiting; uncertain submissions are not automatically rebroadcast. If approval succeeds but execution fails before swap submission, the service attempts a separately simulated zero-allowance cleanup and records `approval_cleanup_required` when cleanup cannot be confirmed.

Uncertain transaction boundaries are durable and fail closed:

- `approval_confirmation_unknown` — an approval hash exists but confirmation timed out; no cleanup or continuation is attempted.
- `approval_reconciliation_required` — a later status check found that approval confirmed; a human must reconcile allowance before any new trade.
- `submission_unknown` — the swap broadcast call returned no hash; approval cleanup is intentionally blocked because the swap may have landed.
- `submitted` — a swap hash is durable but its receipt is pending or unavailable.
- `confirmed` — a later status check reconciled a successful persisted receipt without rebroadcasting.

When onchain approval time forces a quote refresh, the refreshed quote is fully decoded and accepted only if the exact request and reviewed route fingerprint are unchanged and its minimum output is no worse than the originally authorized quote. Both quote IDs and both minimums are persisted in the trade record.

A successful swap requires:

- successful receipt;
- exact source-balance decrease;
- output increase at least equal to the quote minimum;
- zero residual allowance.

An X failure remains nonfatal to an already successful trade. SQLite uniqueness and atomic state transitions prevent duplicate execution and duplicate posts.

## Live StonkBrokers adapter

Pinned verified deployment:

| Contract | Address |
|---|---|
| StonkBrokers NFT | `0x539CdD042c2f3d93EbC5BE7DfFf0c79F3B4fAbF0` |
| Custom ERC-6551 registry | `0x28c154CbdeaeCbF5f72B6aE48535ab9A431a4161` |
| Account implementation | `0xE946075125843aAdb5e40e59f513d929AF507C4B` |
| LI.FI diamond | `0xB477751B76CF82d00a686A1232f5fCD772414Af3` |

Account salt is `bytes32(0)`. Account writes use `executeCall(address,uint256,bytes)`. The allowed outer swap selector is `0x5fd9ae2e`.

Normal StonkBroker minting creates and funds the TBA. The MVP fails closed if a canonical account is unexpectedly undeployed; it does not silently create an anomalous mainnet account.

## Live CCFF00 adapter

The second adapter pins the CCFF00 NFT `0x505A22Ffed8d37ebE580FfD98d2Cdb0021189146`, CCFF00 token `0x73CB777311Dc5e464C53Ddafb4496Fd87fE0eC97`, canonical ERC-6551 registry `0x000000006551c19487814612e58FE06813775758`, implementation `0x03dA8C9df253a4401b08629a6F50E4c4E8e248cC`, and salt `0x448cc5ed5a52db42393a3d48476af932464724d8262648ad18b66d2ffef1a8e0` on chain 4663. It independently reconstructs the standard ERC-6551 v0.3.1 account creation code and verifies the exact token-bound runtime. Writes use `execute(address,uint256,bytes,uint8)` with operation `0` only. Counterfactual wallets are reported as activation-required but are never activated automatically.

## Local setup

Requirements:

- Node.js 22.5 or newer (`node:sqlite`)
- npm 10+

```bash
git clone https://github.com/hempmillionaire/erc-6551-agent.git
cd erc-6551-agent
npm ci
cp .env.example .env
```

Run stdio MCP:

```bash
npm run build
node dist/stdio.js
```

Run local streamable HTTP MCP:

```bash
npm run build
node dist/index.js
# health: http://127.0.0.1:8787/health
# MCP:    http://127.0.0.1:8787/mcp
```

The HTTP listener binds to loopback and uses the MCP SDK's DNS-rebinding Host validation. Allowed Host header hostnames are 127.0.0.1, localhost, and agent.hoodstreet.capital (for a future Cloudflare Tunnel fronting loopback). Public MCP URL form is https://agent.hoodstreet.capital/mcp (no trailing characters or backticks). Write-mode HTTP refuses to start without MCP_HTTP_AUTH_TOKEN, rejects browser-origin requests, and requires the bearer token on the /mcp path. Stdio remains the preferred write-mode boundary. Put TLS and stronger identity-aware authentication in a reviewed gateway before any remote exposure. Do not use agent.ccff00.club.

## Environment variables

| Variable | Required | Description |
|---|---:|---|
| `AGENT_ADAPTER` | yes | `stonkbrokers` or `ccff00` |
| `AGENT_MODE` | yes | `readonly` or `write` |
| `AGENT_RPC_URL` | no | Robinhood mainnet RPC override |
| `AGENT_OWNER_PRIVATE_KEY` | write only | Dedicated current NFT-owner signer |
| `CCFF00_MAX_RAW` | no | Digits-only CCFF00 raw-unit ceiling |
| `STONK_MODE` | legacy alias | Adapter-neutral `AGENT_MODE` takes precedence |
| `STONK_RPC_URL` | legacy alias | Adapter-neutral `AGENT_RPC_URL` takes precedence |
| `STONK_STATE_PATH` | no | SQLite ledger path |
| `PORT` | no | Loopback HTTP port; default `8787` |
| `STONK_OWNER_PRIVATE_KEY` | write only | Dedicated current NFT-owner signer |
| `STONK_MAX_RAW_AAPL` | no | Digits-only AAPL raw-unit ceiling |
| `STONK_MAX_RAW_AMZN` | no | Digits-only AMZN raw-unit ceiling |
| `STONK_MAX_RAW_NVDA` | no | Digits-only NVDA raw-unit ceiling |
| `STONK_MAX_SLIPPAGE_BPS` | no | Server slippage ceiling, 1–500 BPS |
| `STONK_CONFIRMATIONS` | no | Required receipt confirmation depth; default `2` |
| `MCP_HTTP_AUTH_TOKEN` | write HTTP | Bearer token of at least 32 characters; not needed for stdio |
| `HOODSTREET_BROWSER_MINT_API_ENABLED` | no | Explicitly enables browser prepare/simulate/confirm routes; default `false` |
| `HOODSTREET_WEB_ORIGINS` | browser API only | Exact comma-separated origins accepted when the browser mint API is enabled |
| `STONK_ALLOWED_NESTED_TARGETS` | no | Comma-separated operator-reviewed additions to pinned Fly `callTo`/`approveTo` addresses |
| `STONK_ALLOWED_NESTED_SELECTORS` | no | Comma-separated operator-reviewed additions to pinned inner selectors |
| `AUTO_POST_TO_X` | no | Safe default `false` |
| `X_USER_ACCESS_TOKEN` | X only | X API v2 user access token |

The adapter pins the reviewed live Fly `FeeForwarder` and `DexAggregator` target/selector pairs discovered during read-only verification. Unknown route components still fail closed. Environment allowlists can add only separately reviewed targets/selectors; they do not enable permissive routing.

## Testing and verification

```bash
npm ci
npm test
npm run typecheck
npm run build
npm audit
npm run verify:live -- 4444
AGENT_ADAPTER=ccff00 npm run verify:live -- 9751
```

`verify:live` performs only RPC reads against StonkBroker `4444`, or Neon `9751` when the CCFF00 adapter is selected. It verifies startup deployment values, canonical account derivation, account identity, owner, trading lock, and balances. It does not quote, sign, post, or write.

## Controlled tiny live-trade procedure

This procedure is intentionally separate from development and requires explicit human authorization:

1. Use a dedicated wallet that currently owns one StonkBroker NFT.
2. Give it only enough ETH for the controlled test.
3. Start with `STONK_MODE=readonly` and `AUTO_POST_TO_X=false`.
4. Review the pinned Fly nested target/spender/selector allowlist against the current live quote; configure only separately reviewed extensions if the approved route changed.
5. Run `get_broker_wallet`, `get_broker_assets`, and `get_stock_balances`.
6. Request a tiny AAPL→AMZN quote using a digits-only raw amount.
7. Inspect token ID, TBA, owner, amount, minimum output, router, and expiry.
8. Run `simulate_trade`. If approval is needed, inspect every approval simulation. The swap is fully simulated again after exact approval confirmation and before broadcast.
9. Stop and obtain explicit authorization for exactly that tiny trade.
10. Restart one process in `STONK_MODE=write` with the dedicated owner's key supplied as a protected secret.
11. Call `execute_trade` once with the quote ID.
12. If confirmation is uncertain, call `get_trade_status`; do not call `execute_trade` again.
13. Verify receipt, exact source decrease, minimum output increase, and zero residual allowance independently on the explorer.
14. Keep X disabled until the onchain result is accepted.
15. Separately configure X user access and call `post_trade_to_x` once.
16. A repeated post call must be rejected by the ledger.

## Limitations

- The MVP assumes one write-mode Node process per signer. Multi-instance signing requires a distributed coordinator such as a Durable Object.
- LI.FI token/route discovery on Robinhood Chain has shown intermittent provider availability. No fallback is used.
- A pre-approval `eth_call` cannot always execute the downstream swap because the router correctly observes the current zero allowance. `simulate_trade` reports this explicitly; `execute_trade` confirms exact approval and then performs the required complete swap simulation before broadcast.
- This code has not been deployed and mainnet writes are never enabled by default.

## License

MIT
