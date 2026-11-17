import { ConcordiumGRPCWebClient, TransactionHash } from "@concordium/web-sdk";
const c = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000, { timeout: 20000 });
const s = await c.getBlockItemStatus(TransactionHash.fromHexString(process.argv[2]));
console.log("  etat :", s.status);
if (s.status === "finalized") {
  const flat = JSON.stringify(s.outcome.summary, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  console.log("  serialisation OK, longueur", flat.length);
  console.log("  destinataire present :", flat.includes(process.env.PAYMENT_RECIPIENT ?? "?"));
  const m = flat.match(/memo[^,]{0,90}/i);
  console.log("  memo brut :", m ? m[0].slice(0, 90) : "(introuvable)");
}
