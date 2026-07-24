# AGENTS.md

## Scope
This repository is **HoodStreet Agent** (`erc-6551-agent`), built by hempmillionaire for HoodStreet (https://hoodstreet.capital). Official MCP: https://agent.hoodstreet.capital/mcp.

It is a standalone reusable ERC-6551 MCP agent framework. Keep collection-specific behavior behind adapters. Public adapters: **CCFF00** (primary HoodStreet surface) and **StonkBrokers** (intentional secondary adapter — keep adapter-specific names and tools as-is).

## Safety invariants
- Never expose arbitrary calldata, generic targets, signed-transaction broadcasting, private keys, or X credentials through MCP.
- All financial inputs are explicit positive digits-only raw-unit strings.
- Mainnet writes require `AGENT_MODE=write` (legacy alias: `STONK_MODE=write`), a dedicated signer that currently owns the NFT, fresh canonical-TBA validation, full outer simulation, gas estimation, receipt confirmation, and balance verification. Prefer `AGENT_*` variables; do not rename legacy `STONK_*` environment keys in this release.
- Never use unlimited approvals or unapproved fallback routes.
- Do not commit `.env`, SQLite state, secrets, signed transactions, or runtime logs.
- No commit, push, deployment, X post, or mainnet write without explicit authorization.

## Verification
Run `npm ci`, `npm test`, `npm run typecheck`, `npm run build`, and `npm audit` before proposing a commit.
