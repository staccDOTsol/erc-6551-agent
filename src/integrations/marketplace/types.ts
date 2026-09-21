/* HoodStreet Agent - Apache-2.0 */
import type { Address, Hex } from "viem";
import type { WalletType } from "../../wallets/types.js";

export type MarketplaceAction = "buy" | "accept-offer" | "create-listing" | "make-offer" | "cancel-order";
export type SeaportItemType = 0 | 1 | 2 | 3;
export interface SeaportOfferItem { itemType: SeaportItemType; token: Address; identifierOrCriteria: string; startAmount: string; endAmount: string }
export interface SeaportConsiderationItem extends SeaportOfferItem { recipient: Address }
export interface SeaportOrderParameters { offerer: Address; zone: Address; offer: readonly SeaportOfferItem[]; consideration: readonly SeaportConsiderationItem[]; orderType: number; startTime: string; endTime: string; zoneHash: Hex; salt: string; conduitKey: Hex; totalOriginalConsiderationItems: number }
export interface SeaportOrderComponents extends SeaportOrderParameters { counter: string }
export interface MarketplaceOrder { parameters: SeaportOrderParameters; signature: Hex }
export interface ExpectedNft { standard: "ERC-721" | "ERC-1155"; collection: Address; tokenId: string; quantity: string }
export interface ExpectedPayment { token: Address; maxOrMinRaw: string; recipients?: readonly { recipient: Address; amountRaw: string }[] }
export interface FulfillmentValidationInput { action: "buy" | "accept-offer"; order: MarketplaceOrder; wallet: Address; nft: ExpectedNft; payment: ExpectedPayment; now: number }
export interface PrepareMarketplaceInput extends FulfillmentValidationInput { chainId: 4663; ccff00TokenId: string; walletType: WalletType }
export interface PrepareOrderInput { action: "create-listing" | "make-offer"; walletType: WalletType; maker: Address; order: SeaportOrderParameters; counter: string; nft: ExpectedNft; payment: ExpectedPayment }
