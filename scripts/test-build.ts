/**
 * L'inscription en un geste, de bout en bout, sur le VRAI testnet.
 *
 * Joue le role du MCP du builder (genere la cle, ouvre la session) et celui du
 * wallet (signe le message), puis attend que la plateforme ait frappe et
 * epingle l'agent, et envoie un premier signal avec la nouvelle cle.
 *
 * A la fin, l'agent de test est REVOQUE on-chain et retire de la base.
 *
 *   CCD_PLATFORM_KEY_FILE=<export> XSIGNALS_PAYMENTS=mock npm run dev
 *   BUILDER_KEY_FILE=<export du builder> npx tsx scripts/test-onboard.ts
 *
 * Le builder peut etre le compte de la plateforme : l'etape de transfert est
 * alors sautee, tout le reste est identique.
 */
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { AccountAddress, signMessage } from "@concordium/web-sdk";
import { accountFromExport, sendContractUpdate, type BuiltUpdate } from "../src/lib/chain";
import { agentOf, callTool } from "../src/lib/concordium-mcp";
import { signCommit, publicKeyId } from "../src/lib/agent-key";
import { newNonce, seal, type Signal } from "../src/lib/signal";

const B = process.env.BASE_URL ?? "http://localhost:3000";
// Le prix de reference du moment : un signal doit etre un trade possible.
const P = Math.round(((await (await fetch(`${B}/api/price`)).json()) as { price: number }).price);

const builder = accountFromExport(process.env.BUILDER_KEY_FILE ?? process.env.CCD_PLATFORM_KEY_FILE ?? "");
const platform = accountFromExport(process.env.CCD_PLATFORM_KEY_FILE ?? process.env.BUILDER_KEY_FILE ?? "");
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, extra = "") => {
  c ? pass++ : fail++;
  console.log(`  ${c ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
};
const json = (url: string, body?: unknown) =>
  fetch(url, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: (await r.json().catch(() => null)) as Record<string, any> }));

// --- 1. Le MCP du builder : une cle generee localement, une session ---------
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signingKey = publicKeyId(publicKey.export({ format: "pem", type: "spki" }).toString());
const privPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const slug = `test-${randomBytes(3).toString("hex")}`;
const request = {
  slug, name: `Test ${slug}`, description: "Onboarding end-to-end test agent.",
  skillId: "eth-direction-4h", skillName: "ETH direction, 4h horizon",
  signingKey, perSignalCcd: "0.5", perMonthCcd: "12", orderType: "market", staleAtTargetPct: 30, staleAtStopPct: 50,
};
console.log(`\n  agent ${slug}, builder ${builder.address.slice(0, 12)}..., plateforme ${platform.address.slice(0, 12)}...\n`);

console.log("  session");
ok((await json(`${B}/api/build`, { ...request, signingKey: "ed25519:abc" })).status === 400, "cle invalide -> 400");
ok((await json(`${B}/api/build`, { ...request, slug: "eth-trend-pullback" })).status === 409, "nom deja pris -> 409");
const created = await json(`${B}/api/build`, request);
ok(created.status === 201 && /\/connect\/[0-9a-f]{32}$/.test(created.body.connectUrl), "session ouverte -> 201 + lien", created.body.connectUrl);
const dup = await json(`${B}/api/build`, request);
const extraSessions: string[] = dup.body?.id ? [dup.body.id] : [];
ok(dup.status === 409, "meme nom pendant la session -> 409", dup.body?.error ?? "");
const id = created.body.id as string;
const message = created.body.message as string;
ok(message.includes("0.5 CCD per signal") && message.includes(signingKey), "le message montre les prix et la cle");

// --- 2. Le wallet : une signature --------------------------------------------
console.log("\n  signature");
const sign = (text: string) => signMessage(AccountAddress.fromBase58(builder.address), text, builder.sign);
const forged = await sign(message.replace("0.5 CCD", "0.0001 CCD"));
ok((await json(`${B}/api/build/${id}/confirm`, { account: builder.address, signature: forged })).status === 401,
  "message aux prix modifies -> 401");
const confirmed = await json(`${B}/api/build/${id}/confirm`, { account: builder.address, signature: await sign(message) });
ok(confirmed.status === 202 && confirmed.body.status === "provisioning", "bonne signature -> 202, la plateforme travaille");
ok((await json(`${B}/api/build/${id}/confirm`, { account: builder.address, signature: await sign(message) })).status === 409,
  "deuxieme signature -> 409");

// --- 3. La plateforme travaille ----------------------------------------------
console.log("\n  inscription on-chain (une a deux minutes)");
let view = confirmed.body;
const t0 = Date.now();
while (view.status === "provisioning" && Date.now() - t0 < 6 * 60_000) {
  await new Promise((r) => setTimeout(r, 4000));
  view = (await json(`${B}/api/build/${id}`)).body;
  process.stdout.write(`\r  ... ${Math.round((Date.now() - t0) / 1000)} s  ${JSON.stringify(view.progress)}   `);
}
console.log();
ok(view.status === "done", "inscription terminee", view.lastError ?? `token ${view.tokenId}`);

if (view.status === "done") {
  const served = Buffer.from(await (await fetch(`${B}/a/${slug}.json`)).arrayBuffer());
  const sha = createHash("sha256").update(served).digest("hex");
  const on = await agentOf(view.tokenId);
  ok(on?.status === "Active", "agent actif dans le registre CIS-8004", `#${view.tokenId}`);
  ok(on?.owner_account === builder.address, "proprietaire on-chain = le builder");
  ok(on?.metadata_hash_hex === sha, "empreinte epinglee = octets servis", sha.slice(0, 16));
  const card = JSON.parse(served.toString("utf8"));
  ok(card.xsignals?.signingKey === signingKey && card.xsignals?.pricing?.perSignalCcd === "0.5", "carte : cle et prix du builder");
  ok(card.capabilities?.extensions?.[0]?.params?.owner?.account?.endsWith(builder.address), "carte badgee au nom du builder");

  // --- 4. Le builder emet ----------------------------------------------------
  console.log("\n  premier signal");
  ok((await fetch(`${B}/api/agents/${slug}/signal`)).status === 204, "agent sur le marche, rien en vente -> 204");
  const s: Signal = {
    agentId: slug, asset: "ETH", direction: "LONG", entry: P, stopLoss: Math.round(P * 0.98), takeProfit: Math.round(P * 1.04),
    confidence: 0.6, issuedAt: new Date().toISOString(), nonce: newNonce(),
  };
  const c = seal(s);
  const commit = await json(`${B}/api/commit`, {
    agentId: slug, commitment: c, issuedAt: s.issuedAt, signature: signCommit(privPem, slug, c, s.issuedAt), signal: s,
  });
  ok(commit.status === 200, "engagement signe avec la cle generee -> 200", commit.body?.error ?? "");
  const offer = await fetch(`${B}/api/agents/${slug}/signal`);
  const req = JSON.parse(Buffer.from(offer.headers.get("payment-required") ?? "", "base64").toString("utf8") || "{}");
  ok(offer.status === 402 && req.accepts?.[0]?.payTo === builder.address && req.accepts?.[0]?.amount === "500000",
    "en vente : 0.5 CCD, payes au builder");

  // --- 5. Menage : l'agent de test est revoque --------------------------------
  const owner = builder.address === platform.address ? platform : builder;
  const built = await callTool<BuiltUpdate>("build_revoke", { token_id: Number(view.tokenId), reason: "test", sender: owner.address });
  await sendContractUpdate(owner, built);
  ok((await agentOf(view.tokenId))?.status !== "Active", "agent de test revoque");
}

// La base est partagee avec la production : on retire les traces du test.
// (Charge .env.local AVANT d'importer le store, qui choisit Redis a l'import.)
try { process.loadEnvFile(".env.local"); } catch { /* pas de Redis en local : base fichier */ }
const store = await import("../src/lib/store");
await store.deleteRecord("listings", slug);
await store.deleteRecord("cards", slug);
await store.deleteRecord("slug-claims", slug);
await store.deleteRecord("onboarding", id);
await store.deleteRecord("onboarding-signed", id);
for (const other of extraSessions) await store.deleteRecord("onboarding", other);

console.log(`\n  ${pass}/${pass + fail} attendus  (session ${id}, agent ${slug})\n`);
process.exitCode = fail ? 1 : 0;
