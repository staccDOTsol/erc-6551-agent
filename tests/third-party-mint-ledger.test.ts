/* HoodStreet Agent - Apache-2.0 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe,expect,it } from "vitest";
import { SqliteThirdPartyMintLedger } from "../src/state/third-party-mint-ledger.js";

const record:any={id:"11111111-1111-4111-8111-111111111111",status:"prepared",expiresAt:Date.now()+1000,operationAccessHash:"aa",profileId:"p",profile:{},ccff00TokenId:"9751",walletType:"eoa",controller:"0x1111111111111111111111111111111111111111",executionAddress:"0x1111111111111111111111111111111111111111",recipient:"0x1111111111111111111111111111111111111111",quantity:"1",paymentRaw:"1",recipientBefore:"0",from:"0x1111111111111111111111111111111111111111",to:"0x2222222222222222222222222222222222222222",value:"1",calldata:"0x12",estimatedGas:"1"};
describe("third-party mint ledger",()=>{it("atomically binds one unexpired hash and blocks duplicates",()=>{const s=new SqliteThirdPartyMintLedger(join(mkdtempSync(join(tmpdir(),"mint-ledger-")),"state.sqlite"));s.create(record);const hash=`0x${"11".repeat(32)}`;expect(s.transition(record.id,["prepared"],"submitted",{transactionHash:hash as any},Date.now())).toBe(true);expect(s.transition(record.id,["prepared"],"submitted",{transactionHash:hash as any},Date.now())).toBe(false);expect(s.get(hash)).toMatchObject({status:"submitted",transactionHash:hash});});it("refuses an expired claim",()=>{const s=new SqliteThirdPartyMintLedger(join(mkdtempSync(join(tmpdir(),"mint-expired-")),"state.sqlite"));s.create({...record,id:"22222222-2222-4222-8222-222222222222",expiresAt:Date.now()-1});expect(s.transition("22222222-2222-4222-8222-222222222222",["prepared"],"submitted",{transactionHash:`0x${"22".repeat(32)}` as any},Date.now())).toBe(false);});});
