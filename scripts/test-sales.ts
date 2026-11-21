/**
 * Les deux modeles de vente, et la validation des engagements, contre un
 * serveur qui tourne (par defaut http://localhost:3000, en mode mock).
 *
 *   PLATFORM_ACCOUNT=<une autre adresse> npm run dev
 *   npx tsx scripts/test-sales.ts
 */
import { buyerClient } from "../src/lib/x402-buyer";
import { loadOrCreateAgentKey, signCommit } from "../src/lib/agent-key";
import { findAgents } from "../src/lib/registry";
import { newNonce, seal, type Signal } from "../src/lib/signal";

const B = process.env.BASE_URL ?? "http://localhost:3000";
// Le prix de reference du moment : un signal doit etre un trade possible.
const P = Math.round(((await (await fetch(`${B}/api/price`)).json()) as { price: number }).price);
const AGENT = process.env.AGENT_TOKEN_ID ?? "omaha";
const SIG = `${B}/api/agents/${AGENT}/signal`;
const SUB = `${B}/api/agents/${AGENT}/subscribe`;
const SELLER = (await findAgents("")).find((e) => e.tokenId === AGENT)?.ownerAccount ?? "";
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, extra = "") => {
  c ? pass++ : fail++;
  console.log(`  ${c ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
};
const x402 = buyerClient("50");

console.log(`\n  agent ${AGENT}, vendeur ${SELLER.slice(0, 14)}...`);

// ---------- /api/commit ------------------------------------------------------
console.log("\n  /api/commit");
const key = loadOrCreateAgentKey(AGENT);
const mk = (over: Partial<Signal> = {}): Signal => ({
  agentId: AGENT, asset: "ETH", direction: "LONG", entry: P, stopLoss: Math.round(P * 0.98), takeProfit: Math.round(P * 1.04),
  confidence: 0.6, issuedAt: new Date().toISOString(), nonce: newNonce(), ...over,
});
const post = (body: unknown) =>
  fetch(`${B}/api/commit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const envelope = (s: Signal, extra: Record<string, unknown> = {}) => {
  const c = seal(s);
  return { agentId: AGENT, commitment: c, issuedAt: s.issuedAt, signature: signCommit(key.privateKey, AGENT, c, s.issuedAt), signal: s, ...extra };
};

ok((await post(envelope(mk(), { dryRun: true }))).status === 200, "dryRun valide -> 200, rien de stocke");
const tampered = envelope(mk());
(tampered.signal as Signal).direction = "SHORT";
ok((await post(tampered)).status === 400, "contenu different de l'empreinte -> 400");
ok((await post(envelope(mk({ issuedAt: new Date(Date.now() - 3600_000).toISOString() })))).status === 400, "issuedAt vieux d'une heure -> 400");
const badSig = envelope(mk());
badSig.signature = signCommit(loadOrCreateAgentKey("test-other").privateKey, AGENT, badSig.commitment, badSig.issuedAt);
ok((await post(badSig)).status === 401, "signe avec une autre cle -> 401");
// La faille fermee : une entree loin du marche fabriquait des gains impossibles.
ok((await post(envelope(mk({ entry: P - 100, stopLoss: P - 110, takeProfit: P - 50 }), { dryRun: true }))).status === 422, "entree market loin du prix -> 422 (trade impossible)");
ok((await post(envelope(mk({ stopLoss: P + 10 }), { dryRun: true }))).status === 422, "stop du mauvais cote -> 422");
ok((await post(envelope(mk({ stopLoss: Math.round(P * 0.85) }), { dryRun: true }))).status === 422, "stop a 15 % de l'entree -> 422 (un perdant ne peut pas courir indefiniment)");
const real = envelope(mk());
ok((await post(real)).status === 200, "engagement valide -> 200");
ok((await post(real)).status === 409, "meme engagement rejoue -> 409");

// ---------- au signal --------------------------------------------------------
console.log("\n  au signal (paye directement au vendeur)");
const first = await fetch(SIG);
const body = (await first.clone().json()) as { subscription?: { priceCcd: string; days: number } };
ok(first.status === 402 && !!first.headers.get("payment-required"), "sans paiement -> 402 + PAYMENT-REQUIRED");
ok(!!body.subscription?.priceCcd && body.subscription.days === 30, "le 402 propose l'abonnement", `${body.subscription?.priceCcd} CCD / ${body.subscription?.days} j`);
const req1 = x402.getPaymentRequiredResponse((h) => first.headers.get(h), body);
ok(!!SELLER && req1.accepts[0].payTo === SELLER, "payTo = le vendeur (proprietaire de l'agent)");
const paid = await fetch(SIG, { headers: x402.encodePaymentSignatureHeader(await x402.createPaymentPayload(req1)) });
const pj = (await paid.json()) as { access?: { kind: string }; signal?: Signal };
ok(paid.status === 200 && pj.access?.kind === "single", "paiement au signal -> 200, signal livre", pj.signal?.direction);

// ---------- abonnement -------------------------------------------------------
console.log("\n  abonnement (paye a la plateforme, commission gardee, reste reverse)");
const s402 = await fetch(SUB, { method: "POST" });
const sb = (await s402.clone().json()) as { platformFeePercent?: number };
ok(s402.status === 402 && typeof sb.platformFeePercent === "number", "sans paiement -> 402, commission annoncee", `${sb.platformFeePercent} %`);
const req2 = x402.getPaymentRequiredResponse((h) => s402.headers.get(h), sb);
ok(req2.accepts[0].payTo !== SELLER, "payTo = la plateforme, pas le vendeur");
const price = BigInt(req2.accepts[0].amount);
const subRes = await fetch(SUB, { method: "POST", headers: x402.encodePaymentSignatureHeader(await x402.createPaymentPayload(req2)) });
type SubJson = {
  token: string;
  subscription: { platformFee: string; sellerShare: string; expiresAt: string };
  payout: { status: string; to: string; amount: string; txHash: string | null };
};
const sj = (await subRes.json()) as SubJson;
ok(subRes.status === 200 && /^[0-9a-f]{64}$/.test(sj.token), "abonnement -> 200 + jeton");
const fee = BigInt(sj.subscription.platformFee);
const share = BigInt(sj.subscription.sellerShare);
ok(fee + share === price && fee * 10n === price * BigInt(sb.platformFeePercent ?? 0) / 10n, "commission + part vendeur = prix paye", `${fee} + ${share}`);
ok(sj.payout.status === "sent" && sj.payout.to === SELLER && sj.payout.amount === sj.subscription.sellerShare, "reversement envoye au vendeur", sj.payout.txHash ?? "");

const withTok = await fetch(SIG, { headers: { authorization: `Bearer ${sj.token}` } });
ok(withTok.status === 200 && ((await withTok.json()) as { access?: { kind: string } }).access?.kind === "subscription", "abonne avec jeton -> 200 gratuit");
ok((await fetch(SIG, { headers: { authorization: `Bearer ${sj.token}` } })).status === 200, "deuxieme lecture -> toujours gratuit");
const wrong = await fetch(SIG, { headers: { authorization: `Bearer ${"0".repeat(64)}` } });
ok(wrong.status === 402, "jeton inconnu -> 402");

const s2 = await fetch(SUB, { method: "POST" });
const req3 = x402.getPaymentRequiredResponse((h) => s2.headers.get(h), await s2.json());
const renew = (await (
  await fetch(SUB, { method: "POST", headers: x402.encodePaymentSignatureHeader(await x402.createPaymentPayload(req3)) })
).json()) as SubJson;
// Prolonge depuis l'echeance precedente, pas depuis aujourd'hui : renouveler
// en avance ne fait rien perdre. (On compare a l'echeance precedente plutot qu'a
// "maintenant", car la base garde les abonnements des executions anterieures.)
const added = (new Date(renew.subscription.expiresAt).getTime() - new Date(sj.subscription.expiresAt).getTime()) / 86_400_000;
ok(Math.abs(added - 30) < 0.01, "renouvellement anticipe -> +30 j apres l'echeance, rien de perdu", `+${added.toFixed(2)} j`);

// ---------- proprietaire non verifie ----------------------------------------
console.log("\n  proprietaire sans identite verifiee (fastalpha)");
const bad = await fetch(`${B}/api/agents/fastalpha/signal`);
ok(bad.status === 403, "le signal -> 403, rien n'est propose a la vente", ((await bad.json()) as { reason?: string }).reason ?? "");
ok((await fetch(`${B}/api/agents/fastalpha/subscribe`, { method: "POST" })).status === 403, "l'abonnement -> 403, rien n'est encaisse");

console.log(`\n  ${pass}/${pass + fail} attendus\n`);
process.exitCode = fail ? 1 : 0;
