# Stage 4 Marketplace Protocol Boundary

HoodStreet Agent is not an OpenSea client. External agents use their own OpenSea MCP/API/browser access and credentials to discover listings, offers, prices, NFTs, and fulfillment/order data. HoodStreet validates only concrete wallet-sensitive Seaport actions and returns a constrained caller-signed transaction or parent EIP-712 payload.

No OpenSea, Blockscout, Etherscan, Alchemy, or marketplace-indexing request is required by an explicit marketplace action.

## Pinned Robinhood Chain protocol

Read-only verification on Robinhood Chain (`chainId 4663`) established:

- Seaport version: `1.6`
- Canonical address: `0x0000000000000068F116a894984e2DB1123eB395`
- Runtime byte length: `23,981`
- Runtime keccak256: `0x95809b70c9659c30188db5fdd87103e24b1a55379af8c851fca393aba0224a00`
- `information()` version: `1.6`
- `information()` conduit controller: `0x00000000F9490004C11Cef243f5400493c00Ad63`

The canonical address is documented by Project OpenSea at <https://github.com/ProjectOpenSea/seaport/blob/main/docs/Deployment.md>. Every preparation checks the configured chain and exact runtime again through `AGENT_RPC_URL`; execution fails closed on drift.

## Supported narrow order profile

Only `fulfillOrder` and `cancel` for this pinned Seaport deployment are generated. Callers never supply calldata or a selector.

Supported orders are deliberately narrower than general Seaport:

- unrestricted `FULL_OPEN` orders
- zero zone and zero zone hash
- direct Seaport transfers using the zero conduit key
- fixed amounts (`startAmount == endAmount`)
- explicit ERC-721 or ERC-1155 token ID and quantity
- explicit native/ERC-20 payment asset
- exact reviewed consideration recipients and amounts
- valid start/end time
- single NFT listing purchases
- single ERC-20-payment NFT offers

Criteria orders, dynamic pricing, partial fills, restricted/contract orders, nonzero zones, nonzero conduits, batches, match/advanced-order methods, native-currency offers, and arbitrary extra consideration are rejected.

## Action matrix

| Action | Parent EOA | Square TBA |
|---|---:|---:|
| Buy supported listing | Supported | Supported |
| Accept supported ERC-20 offer / sell NFT | Supported when direct Seaport approval exists | Supported when direct Seaport approval exists |
| Prepare exact ERC-20 Seaport approval | Supported | Supported through existing Square driver |
| Prepare NFT approval/revocation | ERC-721 token-specific; ERC-1155 collection-wide with warning | Same through existing Square driver |
| Prepare listing EIP-712 payload | Supported for caller signing | Disabled |
| Prepare offer EIP-712 payload | Supported for caller signing | Disabled |
| Onchain cancel supported order | Supported | Supported when Square is the order maker |
| OpenSea publication/API delisting | External agent | External agent |

Square-created listing/offer signatures remain disabled because no reviewed deployed Square EIP-1271/Seaport contract-order authorization path was positively established. This does not affect Square buying, supported offer acceptance, approvals, cancellation, transfers, swaps, wrapping, or minting.

## Signing boundary

`prepare_marketplace_order_signature` returns only fixed Seaport 1.6 `OrderComponents` typed data after validating:

- domain name/version/chain/verifying contract
- current parent wallet and current Seaport counter
- maker
- complete offer and consideration arrays
- item types, contracts, identifiers, quantities, recipients, fees
- start/end time, salt, zone, zone hash, conduit key and order type

It does not expose generic typed-data signing. The caller signs the returned constrained payload. The external agent publishes the signature using its own marketplace access.

## Approval boundary

No approval is automatic. `prepare_marketplace_approval` requires a separate explicit call:

- ERC-20 approvals are exact raw amounts to the pinned Seaport address. Exact existing allowance is a no-op; a different nonzero allowance requires a separately confirmed zero-reset before the exact amount; explicit zero revocation is supported.
- ERC-721 approval is token-specific and can be explicitly revoked.
- ERC-1155 requires `setApprovalForAll`; it is supported only with an explicit warning and can be explicitly revoked.
- Nonzero conduits/operators are unsupported.

## Cancellation semantics

`prepare_marketplace_cancellation` creates an onchain Seaport `cancel` transaction by the exact selected maker. It is separate from:

- cancelling an unsubmitted CCFF00 operation
- OpenSea API delisting
- an external agent asking OpenSea to stop displaying an order
- approval revocation

Only confirmed onchain cancellation is described as protocol cancellation.
