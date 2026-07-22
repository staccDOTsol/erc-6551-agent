import { loadConfig } from "../src/env.js";
import { createApplication } from "../src/app.js";
import { json } from "../src/lib/json.js";

const tokenId = BigInt(process.argv[2] ?? "4444");
const config = loadConfig({ STONK_MODE: "readonly", STONK_STATE_PATH: ":memory:", STONK_RPC_URL: process.env.STONK_RPC_URL });
const app = await createApplication(config);
const [wallet, assets] = await Promise.all([app.adapter.resolveAccount(tokenId), app.adapter.getAssets(tokenId)]);
process.stdout.write(`${json({ verifiedAt: new Date().toISOString(), chainId: await app.publicClient.getChainId(), mode: config.mode, wallet, native: assets.native, fundedToken: assets.fundedToken, initialWalletGrant: assets.initialWalletGrant, stocks: assets.stocks })}\n`);
