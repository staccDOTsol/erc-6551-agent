/* HoodStreet Agent - Apache-2.0 */
import { describe, expect, it } from "vitest";
import { decodeFunctionData } from "viem";
import { SEAPORT_1_6, SEAPORT_1_6_RUNTIME_HASH, seaportAbi, validateAndEncodeFulfillment, buildOrderTypedData, validateCancellation } from "../../src/integrations/marketplace/seaport.js";
import type { MarketplaceOrder } from "../../src/integrations/marketplace/types.js";

const SELLER="0x1111111111111111111111111111111111111111" as const;
const BUYER="0x2222222222222222222222222222222222222222" as const;
const NFT="0x3333333333333333333333333333333333333333" as const;
const WETH="0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73" as const;
const FEE="0x4444444444444444444444444444444444444444" as const;
const ZERO="0x0000000000000000000000000000000000000000" as const;
const KEY=`0x${"00".repeat(32)}` as const;
const SIG=`0x${"11".repeat(65)}` as const;
const now=2_000_000_000;

function listing(overrides:Partial<MarketplaceOrder>={}):MarketplaceOrder{return {parameters:{offerer:SELLER,zone:ZERO,offer:[{itemType:2,token:NFT,identifierOrCriteria:"9",startAmount:"1",endAmount:"1"}],consideration:[{itemType:0,token:ZERO,identifierOrCriteria:"0",startAmount:"90",endAmount:"90",recipient:SELLER},{itemType:0,token:ZERO,identifierOrCriteria:"0",startAmount:"10",endAmount:"10",recipient:FEE}],orderType:0,startTime:String(now-10),endTime:String(now+1000),zoneHash:KEY,salt:"7",conduitKey:KEY,totalOriginalConsiderationItems:2},signature:SIG,...overrides};}
function offer(overrides:Partial<MarketplaceOrder>={}):MarketplaceOrder{return {parameters:{offerer:BUYER,zone:ZERO,offer:[{itemType:1,token:WETH,identifierOrCriteria:"0",startAmount:"100",endAmount:"100"}],consideration:[{itemType:2,token:NFT,identifierOrCriteria:"9",startAmount:"1",endAmount:"1",recipient:BUYER}],orderType:0,startTime:String(now-10),endTime:String(now+1000),zoneHash:KEY,salt:"8",conduitKey:KEY,totalOriginalConsiderationItems:1},signature:SIG,...overrides};}

describe("Seaport 1.6 narrow marketplace validation",()=>{
  it("pins the verified Robinhood Chain deployment/runtime",()=>{expect(SEAPORT_1_6).toBe("0x0000000000000068F116a894984e2DB1123eB395");expect(SEAPORT_1_6_RUNTIME_HASH).toBe("0x95809b70c9659c30188db5fdd87103e24b1a55379af8c851fca393aba0224a00");});
  it("encodes a native listing purchase with exact NFT, recipient, fees and max payment",()=>{const x=validateAndEncodeFulfillment({action:"buy",order:listing(),wallet:BUYER,nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"90"},{recipient:FEE,amountRaw:"10"}]},now});expect(x.value).toBe(100n);const decoded=decodeFunctionData({abi:seaportAbi,data:x.calldata});expect(decoded.functionName).toBe("fulfillOrder");});
  it("encodes an ERC20 offer acceptance with exact proceeds and NFT",()=>{const x=validateAndEncodeFulfillment({action:"accept-offer",order:offer(),wallet:SELLER,nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:WETH,maxOrMinRaw:"100"},now});expect(x.value).toBe(0n);expect(x.expectedProceedsRaw).toBe(100n);});
  it.each([
    ["expired",()=>listing({parameters:{...listing().parameters,endTime:String(now-1)}})],
    ["wrong protocol zone",()=>listing({parameters:{...listing().parameters,zone:FEE}})],
    ["malicious conduit",()=>listing({parameters:{...listing().parameters,conduitKey:`0x${"01".repeat(32)}` as `0x${string}`}})],
    ["changed fee",()=>listing({parameters:{...listing().parameters,consideration:[...listing().parameters.consideration,{itemType:0,token:ZERO,identifierOrCriteria:"0",startAmount:"1",endAmount:"1",recipient:BUYER}],totalOriginalConsiderationItems:3}})],
    ["wrong NFT",()=>listing({parameters:{...listing().parameters,offer:[{...listing().parameters.offer[0],token:FEE}]}})],
    ["wrong quantity",()=>listing({parameters:{...listing().parameters,offer:[{...listing().parameters.offer[0],startAmount:"2",endAmount:"2"}]}})],
  ])("rejects %s",(_name,make)=>expect(()=>validateAndEncodeFulfillment({action:"buy",order:make(),wallet:BUYER,nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"90"},{recipient:FEE,amountRaw:"10"}]},now})).toThrow());
  it("rejects excessive payment and malformed signatures",()=>{expect(()=>validateAndEncodeFulfillment({action:"buy",order:listing(),wallet:BUYER,nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"99"},now})).toThrow(/payment/i);expect(()=>validateAndEncodeFulfillment({action:"buy",order:listing({signature:"0x12"}),wallet:BUYER,nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"90"},{recipient:FEE,amountRaw:"10"}]},now})).toThrow(/signature/i);});
  it("builds only constrained parent EIP-712 listing/offer typed data and disables Square signatures",()=>{const typed=buildOrderTypedData({action:"create-listing",walletType:"eoa",maker:SELLER,order:listing().parameters,counter:"3",nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"90"},{recipient:FEE,amountRaw:"10"}]}});expect(typed.domain).toMatchObject({name:"Seaport",version:"1.6",chainId:4663,verifyingContract:SEAPORT_1_6});expect(()=>buildOrderTypedData({action:"create-listing",walletType:"ccff00-erc6551",maker:SELLER,order:listing().parameters,counter:"3",nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"90"},{recipient:FEE,amountRaw:"10"}]}})).toThrow(/Square.*unsupported/i);});
  it("rejects maker signatures when reviewed fees differ",()=>{expect(()=>buildOrderTypedData({action:"create-listing",walletType:"eoa",maker:SELLER,order:listing().parameters,counter:"3",nft:{standard:"ERC-721",collection:NFT,tokenId:"9",quantity:"1"},payment:{token:ZERO,maxOrMinRaw:"100",recipients:[{recipient:SELLER,amountRaw:"91"},{recipient:FEE,amountRaw:"9"}]}})).toThrow(/fees|recipients/i);});
  it("constructs onchain cancellation only for the exact maker",()=>{const c=validateCancellation({wallet:SELLER,order:{...listing().parameters,counter:"3"}});expect(decodeFunctionData({abi:seaportAbi,data:c.calldata}).functionName).toBe("cancel");expect(()=>validateCancellation({wallet:BUYER,order:{...listing().parameters,counter:"3"}})).toThrow(/maker/i);});
  it("rejects cancellation outside the closed zero-conduit profile",()=>{expect(()=>validateCancellation({wallet:SELLER,order:{...listing().parameters,conduitKey:`0x${"01".repeat(32)}`,counter:"3"}})).toThrow(/conduit/i);});
});
