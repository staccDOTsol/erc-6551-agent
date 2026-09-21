/* HoodStreet Agent - Apache-2.0 */
import { encodeFunctionData, getAddress, hashStruct, zeroAddress, type Address, type Hex } from "viem";
import type { FulfillmentValidationInput, PrepareOrderInput, SeaportConsiderationItem, SeaportOfferItem, SeaportOrderComponents, SeaportOrderParameters } from "./types.js";
import { CCFF00_DEPLOYMENT } from "../../adapters/ccff00/deployment.js";

export const SEAPORT_1_6 = "0x0000000000000068F116a894984e2DB1123eB395" as Address;
export const SEAPORT_1_6_RUNTIME_HASH = "0x95809b70c9659c30188db5fdd87103e24b1a55379af8c851fca393aba0224a00" as Hex;
export const SEAPORT_1_6_CONDUIT_CONTROLLER = "0x00000000F9490004C11Cef243f5400493c00Ad63" as Address;
export const ZERO_CONDUIT_KEY = `0x${"00".repeat(32)}` as Hex;
const ZERO_HASH = ZERO_CONDUIT_KEY;
export const SEAPORT_ORDER_TYPES = {OfferItem:[{name:"itemType",type:"uint8"},{name:"token",type:"address"},{name:"identifierOrCriteria",type:"uint256"},{name:"startAmount",type:"uint256"},{name:"endAmount",type:"uint256"}],ConsiderationItem:[{name:"itemType",type:"uint8"},{name:"token",type:"address"},{name:"identifierOrCriteria",type:"uint256"},{name:"startAmount",type:"uint256"},{name:"endAmount",type:"uint256"},{name:"recipient",type:"address"}],OrderComponents:[{name:"offerer",type:"address"},{name:"zone",type:"address"},{name:"offer",type:"OfferItem[]"},{name:"consideration",type:"ConsiderationItem[]"},{name:"orderType",type:"uint8"},{name:"startTime",type:"uint256"},{name:"endTime",type:"uint256"},{name:"zoneHash",type:"bytes32"},{name:"salt",type:"uint256"},{name:"conduitKey",type:"bytes32"},{name:"counter",type:"uint256"}]} as const;
export const hashSeaportOrderComponents=(message:any)=>hashStruct({data:message,primaryType:"OrderComponents",types:SEAPORT_ORDER_TYPES});

const offerItem = { type: "tuple", components: [{name:"itemType",type:"uint8"},{name:"token",type:"address"},{name:"identifierOrCriteria",type:"uint256"},{name:"startAmount",type:"uint256"},{name:"endAmount",type:"uint256"}] } as const;
const considerationItem = { type: "tuple", components: [...offerItem.components,{name:"recipient",type:"address"}] } as const;
const orderParameters = { type:"tuple", components:[{name:"offerer",type:"address"},{name:"zone",type:"address"},{name:"offer",type:"tuple[]",components:offerItem.components},{name:"consideration",type:"tuple[]",components:considerationItem.components},{name:"orderType",type:"uint8"},{name:"startTime",type:"uint256"},{name:"endTime",type:"uint256"},{name:"zoneHash",type:"bytes32"},{name:"salt",type:"uint256"},{name:"conduitKey",type:"bytes32"},{name:"totalOriginalConsiderationItems",type:"uint256"}] } as const;
const orderComponents = { type:"tuple", components:[...orderParameters.components.slice(0,10),{name:"counter",type:"uint256"}] } as const;
export const seaportAbi = [
  {type:"function",name:"information",stateMutability:"view",inputs:[],outputs:[{name:"version",type:"string"},{name:"domainSeparator",type:"bytes32"},{name:"conduitController",type:"address"}]},
  {type:"function",name:"getCounter",stateMutability:"view",inputs:[{name:"offerer",type:"address"}],outputs:[{type:"uint256"}]},
  {type:"function",name:"getOrderHash",stateMutability:"view",inputs:[{name:"order",...orderComponents}],outputs:[{type:"bytes32"}]},
  {type:"function",name:"getOrderStatus",stateMutability:"view",inputs:[{name:"orderHash",type:"bytes32"}],outputs:[{name:"isValidated",type:"bool"},{name:"isCancelled",type:"bool"},{name:"totalFilled",type:"uint256"},{name:"totalSize",type:"uint256"}]},
  {type:"function",name:"fulfillOrder",stateMutability:"payable",inputs:[{name:"order",type:"tuple",components:[{name:"parameters",...orderParameters},{name:"signature",type:"bytes"}]},{name:"fulfillerConduitKey",type:"bytes32"}],outputs:[{type:"bool"}]},
  {type:"function",name:"cancel",stateMutability:"nonpayable",inputs:[{name:"orders",type:"tuple[]",components:orderComponents.components}],outputs:[{type:"bool"}]},
] as const;

const digits=(v:string,label:string,allowZero=false)=>{if(!(allowZero?/^\d+$/:/^[1-9]\d*$/.test(v)))throw new Error(`${label} must be a ${allowZero?"digits-only":"positive digits-only"} integer.`);return BigInt(v)};
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const normalizeOffer=(i:SeaportOfferItem)=>({itemType:i.itemType,token:getAddress(i.token),identifierOrCriteria:digits(i.identifierOrCriteria,"Identifier",true),startAmount:digits(i.startAmount,"Start amount"),endAmount:digits(i.endAmount,"End amount")});
const normalizeConsideration=(i:SeaportConsiderationItem)=>({...normalizeOffer(i),recipient:getAddress(i.recipient)});
export function normalizeParameters(p:SeaportOrderParameters){return {offerer:getAddress(p.offerer),zone:getAddress(p.zone),offer:p.offer.map(normalizeOffer),consideration:p.consideration.map(normalizeConsideration),orderType:p.orderType,startTime:digits(p.startTime,"Start time",true),endTime:digits(p.endTime,"End time"),zoneHash:p.zoneHash,salt:digits(p.salt,"Salt",true),conduitKey:p.conduitKey,totalOriginalConsiderationItems:BigInt(p.totalOriginalConsiderationItems)};}
function closedOrder(p:SeaportOrderParameters){
 if(!same(p.zone,zeroAddress)||p.orderType!==0)throw new Error("Only unrestricted FULL_OPEN zero-zone orders are supported.");
 if(p.conduitKey.toLowerCase()!==ZERO_CONDUIT_KEY)throw new Error("Only direct Seaport transfers with the zero conduit key are supported.");
 if(p.zoneHash.toLowerCase()!==ZERO_HASH)throw new Error("Unexpected zone hash.");
 if(p.totalOriginalConsiderationItems!==p.consideration.length)throw new Error("Consideration item count mismatch.");
 for(const i of [...p.offer,...p.consideration])if(i.startAmount!==i.endAmount)throw new Error("Dynamic marketplace amounts are unsupported.");
}
function base(p:SeaportOrderParameters,now:number){
 closedOrder(p);
 const start=digits(p.startTime,"Start time",true),end=digits(p.endTime,"End time");if(BigInt(now)<start||BigInt(now)>=end)throw new Error("Marketplace order is not active.");
}
function nftType(standard:"ERC-721"|"ERC-1155"){return standard==="ERC-721"?2:3}
function validateMakerShape(action:"create-listing"|"make-offer",p:SeaportOrderParameters){const nftItems=[...p.offer,...p.consideration].filter(i=>i.itemType===2||i.itemType===3);if(nftItems.some(i=>same(i.token,CCFF00_DEPLOYMENT.nft)))throw new Error("Marketplace orders for the controlling CCFF00 collection are unsupported.");if(action==="create-listing"){if(p.offer.length!==1||![2,3].includes(p.offer[0].itemType)||p.consideration.some(i=>![0,1].includes(i.itemType)))throw new Error("Listing signature supports exactly one NFT offer and payment-only consideration.");}else{if(p.offer.length!==1||p.offer[0].itemType!==1||p.consideration.length!==1||![2,3].includes(p.consideration[0].itemType)||p.consideration[0].recipient.toLowerCase()!==p.offerer.toLowerCase())throw new Error("Offer signature supports one ERC-20 payment and one NFT to the maker.");}}
function validateMakerTerms(input:PrepareOrderInput){const p=input.order,nft=input.nft,payment=input.payment,qty=digits(nft.quantity,"NFT quantity"),exact=digits(payment.maxOrMinRaw,"Marketplace payment");if(input.action==="create-listing"){const item=p.offer[0];if(item.itemType!==nftType(nft.standard)||!same(item.token,nft.collection)||digits(item.identifierOrCriteria,"Token ID",true)!==digits(nft.tokenId,"Token ID",true)||digits(item.startAmount,"NFT quantity")!==qty)throw new Error("Listing signature NFT differs from reviewed terms.");let total=0n;const actual=[];for(const c of p.consideration){if(c.itemType!==(same(payment.token,zeroAddress)?0:1)||!same(c.token,payment.token))throw new Error("Listing signature payment asset differs from reviewed terms.");const amount=digits(c.startAmount,"Payment");total+=amount;actual.push([getAddress(c.recipient).toLowerCase(),amount.toString()]);}if(total!==exact||!payment.recipients||JSON.stringify(actual)!==JSON.stringify(payment.recipients.map(x=>[getAddress(x.recipient).toLowerCase(),digits(x.amountRaw,"Expected consideration").toString()])))throw new Error("Listing signature price, fees, or recipients differ from reviewed terms.");}else{const pay=p.offer[0],item=p.consideration[0];if(pay.itemType!==1||!same(pay.token,payment.token)||digits(pay.startAmount,"Offer payment")!==exact)throw new Error("Offer signature payment differs from reviewed terms.");if(item.itemType!==nftType(nft.standard)||!same(item.token,nft.collection)||digits(item.identifierOrCriteria,"Token ID",true)!==digits(nft.tokenId,"Token ID",true)||digits(item.startAmount,"NFT quantity")!==qty||!same(item.recipient,input.maker))throw new Error("Offer signature NFT terms differ from reviewed terms.");}}
export function validateAndEncodeFulfillment(input:FulfillmentValidationInput){
 if(same(input.nft.collection,CCFF00_DEPLOYMENT.nft))throw new Error("Marketplace actions for the controlling CCFF00 collection are unsupported.");
 const {order,payment,nft}=input;base(order.parameters,input.now);if(!/^0x[0-9a-fA-F]{130}$/.test(order.signature))throw new Error("Invalid Seaport order signature.");
 const qty=digits(nft.quantity,"NFT quantity"),limit=digits(payment.maxOrMinRaw,input.action==="buy"?"Maximum payment":"Minimum proceeds");
 let value=0n,expectedProceedsRaw=0n;
 if(input.action==="buy"){
  if(order.parameters.offer.length!==1)throw new Error("Listing must offer exactly one NFT.");const item=order.parameters.offer[0];
  if(item.itemType!==nftType(nft.standard)||!same(item.token,nft.collection)||digits(item.identifierOrCriteria,"Token ID",true)!==digits(nft.tokenId,"Token ID",true)||digits(item.startAmount,"NFT quantity")!==qty)throw new Error("Listing NFT terms do not match the reviewed action.");
  if(order.parameters.consideration.length<1)throw new Error("Listing has no consideration.");let total=0n;const actual=[];
  for(const c of order.parameters.consideration){if(c.itemType!==(same(payment.token,zeroAddress)?0:1)||!same(c.token,payment.token)||digits(c.identifierOrCriteria,"Payment identifier",true)!==0n)throw new Error("Unexpected payment asset or consideration item.");const amount=digits(c.startAmount,"Payment");total+=amount;actual.push({recipient:getAddress(c.recipient),amountRaw:amount.toString()});}
  if(total>limit)throw new Error("Listing payment exceeds the approved maximum.");
  if(!payment.recipients||JSON.stringify(actual.map(x=>[x.recipient.toLowerCase(),x.amountRaw]))!==JSON.stringify(payment.recipients.map(x=>[getAddress(x.recipient).toLowerCase(),digits(x.amountRaw,"Expected consideration").toString()])))throw new Error("Consideration recipients or fees differ from reviewed terms.");
  value=same(payment.token,zeroAddress)?total:0n;
 }else{
  if(order.parameters.offer.length!==1||order.parameters.consideration.length!==1)throw new Error("Only single-payment single-NFT offers are supported.");const pay=order.parameters.offer[0],item=order.parameters.consideration[0];
  if(pay.itemType!==1||!same(pay.token,payment.token)||digits(pay.identifierOrCriteria,"Payment identifier",true)!==0n)throw new Error("Offer payment asset does not match.");expectedProceedsRaw=digits(pay.startAmount,"Offer proceeds");if(expectedProceedsRaw<limit)throw new Error("Offer proceeds are below the approved minimum.");
  if(item.itemType!==nftType(nft.standard)||!same(item.token,nft.collection)||digits(item.identifierOrCriteria,"Token ID",true)!==digits(nft.tokenId,"Token ID",true)||digits(item.startAmount,"NFT quantity")!==qty||!same(item.recipient,order.parameters.offerer))throw new Error("Offer NFT terms or recipient do not match.");
 }
 const normalized={parameters:normalizeParameters(order.parameters),signature:order.signature};
 const calldata=encodeFunctionData({abi:seaportAbi,functionName:"fulfillOrder",args:[normalized,ZERO_CONDUIT_KEY]});return {target:SEAPORT_1_6,value,calldata,expectedProceedsRaw};
}
export function buildOrderTypedData(input:PrepareOrderInput){if(input.walletType!=="eoa")throw new Error("Square-created listing and offer signatures are unsupported: no reviewed Square EIP-1271 authorization path is established.");if(!same(input.maker,input.order.offerer))throw new Error("Order maker does not match selected parent wallet.");base(input.order,Number(input.order.startTime));validateMakerShape(input.action,input.order);validateMakerTerms(input);const message={...normalizeParameters(input.order),counter:digits(input.counter,"Counter",true)};return {domain:{name:"Seaport",version:"1.6",chainId:4663,verifyingContract:SEAPORT_1_6},types:SEAPORT_ORDER_TYPES,primaryType:"OrderComponents" as const,message};}
export function validateCancellation(input:{wallet:Address;order:SeaportOrderComponents}){if(!same(input.wallet,input.order.offerer))throw new Error("Selected wallet is not the order maker.");closedOrder(input.order);const action=input.order.offer.length===1&&[2,3].includes(input.order.offer[0].itemType)?"create-listing":"make-offer";validateMakerShape(action,input.order);const normalized={...normalizeParameters(input.order),counter:digits(input.order.counter,"Counter",true)};return {target:SEAPORT_1_6,value:0n,components:normalized,calldata:encodeFunctionData({abi:seaportAbi,functionName:"cancel",args:[[normalized]]})};}
