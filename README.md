# HoodStreet Agent (`erc-6551-agent`)

**Built by hempmillionaire for HoodStreet**  
https://hoodstreet.capital

**Official HoodStreet MCP:**  
https://agent.hoodstreet.capital/mcp

A reusable **Model Context Protocol (MCP) agent** for ERC-6551 token-bound accounts on Robinhood Chain, with public adapters for **CCFF00 / Neon** and **StonkBrokers**.

The repository name remains **`hempmillionaire/erc-6551-agent`**. This release focuses on clear attribution, Apache-2.0 licensing, and operator documentation—not a runtime redesign.

> **Mainnet software.** Prefer readonly mode. Use a dedicated wallet with deliberately limited gas and assets for any write-mode work. Private keys stay in protected server-side environment variables and are never sent through MCP.

## Attribution

| | |
|---|---|
| **Project** | HoodStreet Agent |
| **Author** | hempmillionaire |
| **Built for** | [HoodStreet](https://hoodstreet.capital) |
| **Official MCP** | [https://agent.hoodstreet.capital/mcp](https://agent.hoodstreet.capital/mcp) |
| **Source** | [https://github.com/hempmillionaire/erc-6551-agent](https://github.com/hempmillionaire/erc-6551-agent) |
| **License** | Apache License, Version 2.0 — see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE) |

**Brand notice:** HoodStreet and CCFF00 names, logos, and visual branding are **not** licensed under Apache-2.0. The license grants **no trademark rights** beyond reasonable attribution. See [`NOTICE`](./NOTICE).

## Highlights

- **Noncustodial caller-owned signing** for CCFF00 trades: the agent prepares and simulates one exact unsigned step at a time; the caller signs and broadcasts locally; the agent verifies the mined transaction and advances.
- **Parent EOA support** for caller-signed Neon trade steps.
- **Canonical CCFF00 ERC-6551 wallet support** with outer `execute(target, value, calldata, 0)` envelopes.
- **23 MCP tools** on the Stage 2 CCFF00 surface, including:
  - `prepare_neon_trade` — next unsigned reset, approval, or swap step
  - `confirm_neon_trade` — verify a submitted hash and return the next step or final result
- Adapter-isolated StonkBrokers tools for stock-token TBA workflows
- Strict quote validation, exact approvals, simulation-before-broadcast, SQLite trade ledgers, and fail-closed security defaults
- Browser mint HTTP API **disabled by default**

## Public MCP tools

Select an adapter with `AGENT_ADAPTER=ccff00` or `AGENT_ADAPTER=stonkbrokers`. Only that adapter’s tool surface is registered.

### CCFF00 / Neon (33 tools in the Stage 4 source)

| Tool | Purpose |
|---|---|
| `get_neon_wallet` | Resolve and independently verify the canonical ERC-6551 wallet |
| `get_neon_assets` | Read native/ERC-20 assets for the selected parent or canonical Square wallet |
| `get_neon_balances` | Read raw balances for the selected parent or canonical Square wallet |
| `get_neon_activity` | Recent ERC-20 activity for the selected parent or canonical Square wallet |
| `get_wallet_token` | Import and directly read any normal ERC-20 by contract address |
| `discover_wallet_tokens` | Discover candidate ERC-20 holdings and directly verify balances |
| `get_wallet_nft` | Import and directly verify an ERC-721 or ERC-1155 |
| `discover_wallet_nfts` | Discover candidate NFTs and directly verify ownership/balances |
| `prepare_wallet_action` | Prepare a caller-signed transfer or canonical WETH wrap/unwrap |
| `confirm_wallet_action` | Match a local broadcast and verify direct asset postconditions |
| `get_wallet_action_status` | Read an isolated wallet action status |
| `list_nft_mint_profiles` | List explicitly registered and reviewed third-party mint profiles |
| `prepare_nft_mint` | Validate, construct, and simulate an exact caller-signed parent/Square mint |
| `confirm_nft_mint` | Match a submitted mint and verify canonical receipt plus resulting NFT ownership/balance |
| `get_nft_mint_status` | Read/reconcile one isolated third-party mint operation |
| `prepare_marketplace_fulfillment` | Validate and simulate one narrow Seaport 1.6 listing purchase or offer acceptance |
| `prepare_marketplace_order_signature` | Prepare constrained parent-EIP-712 listing/offer data; never generic typed data |
| `prepare_marketplace_cancellation` | Prepare exact onchain Seaport maker cancellation |
| `prepare_marketplace_approval` | Prepare explicit exact-token or warned collection approval/revocation |
| `confirm_marketplace_action` | Match transaction and verify canonical marketplace postconditions |
| `get_marketplace_action_status` | Read isolated CCFF00-side marketplace operation state |
| `get_neon_trade_quote` | Fully validated exact-input LI.FI/Fly quote |
| `simulate_neon_trade` | Simulate exact approvals and swap via `execute(..., 0)` |
| `prepare_neon_trade` | **Caller-signed:** prepare/simulate the next unsigned step |
| `confirm_neon_trade` | **Caller-signed:** verify a local broadcast and advance |
| `execute_neon_trade` | Server-signed path (write mode only; not used by the public readonly MCP) |
| `get_neon_trade_status` | Persisted trade, receipt, verification, and X state |
| `post_neon_trade_to_x` | Canonical confirmation post for a verified trade |
| `prepare_ccff00_mint` | Prepare an exact public mint for the configured agent EOA |
| `simulate_ccff00_mint` | Revalidate and simulate a prepared mint |
| `execute_ccff00_mint` | Execute a prepared mint in write mode |
| `recover_ccff00_mint` | Explicit rebroadcast of a hash-verified mint |
| `get_ccff00_mint_status` | Mint preparation/simulation/receipt status |

### StonkBrokers (8 tools)

| Tool | Purpose |
|---|---|
| `get_broker_wallet` | Resolve and verify the canonical TBA |
| `get_broker_assets` | Native balance, funded token, grant, stock inventory |
| `get_stock_balances` | Raw AAPL / AMZN / NVDA balances |
| `get_trade_quote` | Validated exact-input Fly quote |
| `simulate_trade` | Outer approval + swap simulation |
| `execute_trade` | Write-mode approval/swap/receipt/balance workflow |
| `get_trade_status` | Persisted execution and verification state |
| `post_trade_to_x` | Server-generated confirmation post |

## Noncustodial caller-signed trading (CCFF00)

The public HoodStreet agent runs in **`AGENT_MODE=readonly`** without a server private key. For Neon trades:

1. Request a quote (`get_neon_trade_quote`), optionally selecting wallet type `eoa` or `ccff00-erc6551`. The response includes a separate operation-access token; store it privately with the quote ID.
2. Call private quote/trade lifecycle tools with both the quote/trade ID and its operation-access token. `prepare_neon_trade` returns **exactly one** unsigned transaction:
   - allowance **reset** (if required),
   - exact **approval** (if required), or
   - **swap**.
3. The **caller** signs and broadcasts that transaction from the parent EOA or via the path that results in the expected onchain `from`.
4. Submit the hash to `confirm_neon_trade`. The service checks mined `from` / `to` / `input` / `value`, waits for a successful receipt, verifies effects, persists progress, and returns the next unsigned step or the final verified result.

The agent never asks for the caller’s private key and never broadcasts caller-signed trades on the caller’s behalf.

The operation-access token isolates private service records; it is not wallet authorization and cannot sign or spend. Parent mode is rechecked against the parent wallet's current owner-wide CCFF00 balance before new holder-gated steps. Parent/Square asset, balance, and activity tools accept the same wallet-type selection and default to the canonical Square wallet for compatibility.

Stage 2 open-wallet tools identify assets by Robinhood Chain ID plus contract address. ERC-20 and NFT discovery is candidate-only until direct contract reads verify balances or ownership. Transfers construct fixed native/ERC-20/ERC-721/ERC-1155 calldata internally and never accept arbitrary targets or calldata. Caller-signed transfers of the CCFF00 Square collection itself remain disabled because ownership-cycle safety cannot be enforced atomically; other directly verified ERC-721 collections remain supported. Native ETH trading uses explicit canonical WETH wrap/swap/unwrap steps through the existing validated route system; an unavailable provider route is reported as `no_supported_route` rather than making the token forbidden. No Stock Token geofence or eligibility policy is implemented.

Stage 3 adds a reusable, profile-gated third-party mint framework for public payable, Merkle allowlist, signed authorization, GTD/FCFS, and officially automation-permitted queue flows. Profiles pin chain, collection, mint target, implementation hash, exact method, price, timing, limits, recipient policy, and eligibility rules. Agent-supplied proofs, authorizations, allocations, queue tickets, and addresses remain untrusted until validated. The default production registry is intentionally empty: no real collection is claimed supported until a reviewed profile is added. The original CCFF00 public mint tools remain separate and unchanged.

The primary integration model is **external-agent supplied identifiers and action data**. External agents discover tokens, NFTs, mints, prices, liquidity, and future marketplace opportunities using their own tools/providers, then pass concrete identifiers and typed evidence to this MCP. Explicit ERC-20, ERC-721, ERC-1155, swap, ETH/WETH, and registered-mint paths validate authoritative onchain facts through the agent's own RPC and do not require Blockscout. Blockscout discovery/activity tools remain optional conveniences only. See [`docs/EXTERNAL-AGENT-DATA-BOUNDARY.md`](docs/EXTERNAL-AGENT-DATA-BOUNDARY.md).

Stage 4 adds a narrow protocol-first marketplace layer for the canonical Robinhood Chain Seaport 1.6 deployment. It validates and constructs supported orders locally; it does not call OpenSea or accept arbitrary fulfillment calldata/typed data. The external agent discovers and publishes through its own marketplace access. See [`docs/MARKETPLACE-PROTOCOL-BOUNDARY.md`](docs/MARKETPLACE-PROTOCOL-BOUNDARY.md).

## Architecture

```text
src/
  core/              Generic ERC-6551 interfaces and CREATE2 clone derivation
  mcp/               MCP server and adapter-specific tool registration
  adapters/
    ccff00/          Canonical registry, Neon wallet policy, trading lock
    stonkbrokers/    Live addresses, ABIs, derivation, Fly swap policy
  wallets/           EOA and CCFF00 ERC-6551 envelope drivers
  services/          Outer calls, approvals, execution, receipts, X
  security/          Raw-unit validation, HTTP auth, authorization
  state/             SQLite trade/operation ledgers and write coordinator
  capabilities/      CCFF00 mint and open-wallet action lifecycles
  http/              Optional browser mint routes (disabled by default)
  lib/               Clients, JSON responses, secret-safe logging
```

Runtime: a single Node.js process with MCP over stdio or streamable HTTP, SQLite WAL ledgers, and a process-level write coordinator. Run only one write-mode process per signer with this MVP.

## Runtime modes

### Read-only — safe default (public HoodStreet posture)

```env
AGENT_ADAPTER=ccff00
AGENT_MODE=readonly
```

No private key is required. Wallet, asset, balance, quote, simulation, and **caller-signed prepare/confirm** tools work. Server-side transaction execution and X posting are rejected without write mode and credentials.

### Write mode (self-hosted / operator only)

```env
AGENT_MODE=write
AGENT_OWNER_PRIVATE_KEY=0x...
```

The key must belong to a **dedicated wallet that currently owns the requested adapter NFT** (or is otherwise authorized for the configured mint path). Ownership, chain, account derivation, bytecode, balances, and allowance are revalidated before writes. Keys stay server-side and never appear in MCP arguments or logs.

## Security model

Pinned chain and contracts, narrow swap policy, and fail-closed validation:

- Robinhood Chain `4663` only for live adapters
- ERC-20 → ERC-20 exact-input routes only where policy allows
- Canonical TBA as sender/receiver for TBA trades
- Approved routers/selectors/nested targets only
- Digits-only raw units and bounded ceilings/slippage
- No Permit2, unlimited approvals, arbitrary calldata, or generic broadcast tools
- Different nonzero allowances are reset before exact approval
- Every write is simulated (and gas-estimated) as the complete outer call
- Submitted hashes are persisted before receipt waiting; uncertain submissions are not automatically rebroadcast
- Browser mint routes remain off unless `HOODSTREET_BROWSER_MINT_API_ENABLED=true`

Uncertain transaction boundaries stay durable and fail closed (`approval_confirmation_unknown`, `submission_unknown`, and related statuses). See source comments and tests for the full matrix.

## Live CCFF00 adapter (summary)

Pinned references include NFT `0x505A22Ffed8d37ebE580FfD98d2Cdb0021189146`, token `0x73CB777311Dc5e464C53Ddafb4496Fd87fE0eC97`, canonical ERC-6551 registry `0x000000006551c19487814612e58FE06813775758`, implementation `0x03dA8C9df253a4401b08629a6F50E4c4E8e248cC`, and the documented salt on chain `4663`. Writes use `execute(address,uint256,bytes,uint8)` with operation `0` only. Counterfactual wallets are reported as activation-required and are never activated automatically. CCFF00-involving quote/approval/simulation/execution paths fail closed while live `tradingEnabled()` is false.

## Live StonkBrokers adapter (summary)

| Contract | Address |
|---|---|
| StonkBrokers NFT | `0x539CdD042c2f3d93EbC5BE7DfFf0c79F3B4fAbF0` |
| Custom ERC-6551 registry | `0x28c154CbdeaeCbF5f72B6aE48535ab9A431a4161` |
| Account implementation | `0xE946075125843aAdb5e40e59f513d929AF507C4B` |
| LI.FI diamond | `0xB477751B76CF82d00a686A1232f5fCD772414Af3` |

Account salt is `bytes32(0)`. Account writes use `executeCall(address,uint256,bytes)`.

## Installation

Requirements:

- Node.js **22.5+** (`node:sqlite`)
- npm 10+

```bash
git clone https://github.com/hempmillionaire/erc-6551-agent.git
cd erc-6551-agent
npm ci
cp .env.example .env
```

## Configuration

Copy `.env.example` and set at least:

```env
AGENT_ADAPTER=ccff00
AGENT_MODE=readonly
AGENT_RPC_URL=https://rpc.mainnet.chain.robinhood.com
STONK_STATE_PATH=./erc-6551-agent.sqlite
PORT=8787
HOODSTREET_BROWSER_MINT_API_ENABLED=false
AUTO_POST_TO_X=false
```

| Variable | Required | Description |
|---|---:|---|
| `AGENT_ADAPTER` | yes | `stonkbrokers` or `ccff00` |
| `AGENT_MODE` | yes | `readonly` or `write` |
| `AGENT_RPC_URL` | no | Robinhood mainnet RPC override |
| `AGENT_OWNER_PRIVATE_KEY` | write only | Dedicated owner/signer key |
| `CCFF00_MAX_RAW` | no | Digits-only CCFF00 raw-unit ceiling |
| `STONK_STATE_PATH` | no | SQLite ledger path |
| `PORT` | no | Loopback HTTP port; default `8787` |
| `STONK_MAX_RAW_*` | no | Per-stock raw-unit ceilings |
| `STONK_MAX_SLIPPAGE_BPS` | no | Slippage ceiling, 1–500 BPS |
| `STONK_CONFIRMATIONS` | no | Receipt confirmation depth; default `2` |
| `MCP_HTTP_AUTH_TOKEN` | write HTTP | Bearer token ≥ 32 chars |
| `HOODSTREET_BROWSER_MINT_API_ENABLED` | no | Default `false` |
| `HOODSTREET_WEB_ORIGINS` | browser API only | Exact allowed origins when mint API is on |
| `AUTO_POST_TO_X` | no | Default `false` |
| `X_USER_ACCESS_TOKEN` | X only | X API v2 user access token |

Legacy `STONK_MODE` / `STONK_RPC_URL` / `STONK_OWNER_PRIVATE_KEY` aliases remain supported; adapter-neutral `AGENT_*` variables take precedence.

## Running locally

Stdio MCP:

```bash
npm run build
node dist/stdio.js
```

Loopback streamable HTTP MCP:

```bash
npm run build
node dist/index.js
# health: http://127.0.0.1:8787/health
# MCP:    http://127.0.0.1:8787/mcp
```

The HTTP listener binds to loopback and uses the MCP SDK’s Host validation. Allowed Host header hostnames include `127.0.0.1`, `localhost`, and `agent.hoodstreet.capital` (for a Cloudflare Tunnel fronting loopback). Write-mode HTTP refuses to start without `MCP_HTTP_AUTH_TOKEN`, rejects browser-origin requests, and requires the bearer token on `/mcp`. Prefer stdio for write-mode. Put TLS and stronger identity-aware authentication in a reviewed gateway before remote exposure.

## Self-hosting

1. Clone this repository and pin a reviewed commit SHA.
2. Run `npm ci`, `npm test`, `npm run typecheck`, and `npm run build`.
3. Deploy only the built tree plus production `.env` (never commit secrets or SQLite state).
4. Prefer `AGENT_MODE=readonly` for public MCP.
5. Bind HTTP to loopback; terminate TLS at a reverse proxy or tunnel you control.
6. Keep `HOODSTREET_BROWSER_MINT_API_ENABLED=false` unless you intentionally expose origin-checked mint routes.
7. Do not place `OWNER_PRIVATE_KEY` / write tokens on public readonly hosts.
8. Back up the SQLite ledger path and treat it as sensitive operational state.
9. Monitor `/health` and process supervision (systemd, container restart policy, etc.).
10. Attribute redistributions with `LICENSE`, `NOTICE`, and reasonable origin credit. Do not imply official HoodStreet status without permission.

Official public instance: **https://agent.hoodstreet.capital/mcp**

## Testing

```bash
npm ci
npm test
npm run typecheck
npm run build
npm audit
npm run verify:live -- 4444
AGENT_ADAPTER=ccff00 npm run verify:live -- 9751
```

`verify:live` performs RPC **reads only**. It does not quote, sign, post, or write.

## Controlled write-mode trading

Write-mode and live mainnet execution require **explicit human authorization** outside this README’s default path. High-level checklist:

1. Dedicated owner wallet with minimal funds.
2. Start readonly; inspect wallet, assets, balances, and a tiny quote.
3. Simulate fully; stop for human review of exact amounts and route.
4. Only then enable a single write-mode process with protected secrets.
5. Prefer caller-signed prepare/confirm for noncustodial CCFF00 flows when available.
6. On uncertain receipts, reconcile via status tools—do not blindly rebroadcast.
7. Keep X disabled until the onchain result is accepted.

## Limitations

- One write-mode Node process per signer unless you add a distributed coordinator.
- LI.FI route discovery on Robinhood Chain can be intermittently unavailable; no permissive fallback.
- Pre-approval simulation may not fully execute the downstream swap while allowance is zero; execution re-simulates after exact approval.
- Mainnet writes are never enabled by default.

## License

Licensed under the **Apache License, Version 2.0**. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

**HoodStreet** and **CCFF00** names, logos, and visual branding are not licensed under Apache-2.0. No trademark rights are granted beyond reasonable attribution.
