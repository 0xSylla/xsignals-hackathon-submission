import { AccountAddress, ConcordiumGRPCWebClient } from "@concordium/web-sdk";
const acc = process.env.PAYMENT_RECIPIENT ?? "";
const c = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000, { timeout: 15000 });
const i = await c.getAccountInfo(AccountAddress.fromBase58(acc));
const ccd = Number(i.accountAmount?.microCcdAmount ?? 0n) / 1e6;
console.log(`  solde : ${ccd.toLocaleString("fr-FR", { minimumFractionDigits: 6 })} CCD`);
console.log(`  nonce : ${i.accountNonce?.value?.toString()}  (1 = aucune transaction jamais envoyee)`);
console.log(`  frais payes depuis le faucet : ${(20000 - ccd).toFixed(6)} CCD`);
