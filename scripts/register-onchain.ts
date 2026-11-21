/**
 * Enregistre un agent de demo dans le VRAI registre CIS-8004 et lui pose le
 * badge Concordium officiel.
 *
 *   npx tsx scripts/register-onchain.ts mint  omaha   1. frappe le NFT d'agent -> token_id
 *                                                      2. pose le badge sur la carte (fichier local)
 *   (deployer la carte a son URL publique)
 *   npx tsx scripts/register-onchain.ts pin   omaha   3. epingle URL + sha256 de la carte on-chain
 *   npx tsx scripts/register-onchain.ts check omaha   4. check_badge : les 15 controles officiels
 *
 * Pourquoi en plusieurs temps : l'empreinte epinglee doit couvrir les octets
 * REELLEMENT servis a l'URL. On ne peut donc epingler qu'une fois la carte
 * publiee, et la carte ne peut porter son token_id qu'une fois le NFT frappe.
 *
 * Ce script signe avec la cle du PROPRIETAIRE (OWNER_KEY_FILE). C'est legitime
 * pour nos agents de demo, dont on detient l'export. Un vrai vendeur signe ces
 * memes transactions depuis son wallet : le MCP de Concordium les prepare sans
 * jamais voir de cle.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountFromExport, sendContractUpdate, type BuiltUpdate } from "../src/lib/chain";
import { explorerUrl } from "../src/lib/commit";
import { callTool } from "../src/lib/concordium-mcp";

const [phase, agent = "omaha"] = process.argv.slice(2);
const BASE = (process.env.PUBLIC_BASE_URL ?? "https://xsignals-rose.vercel.app").replace(/\/+$/, "");
const CARD_PATH = join("public", "agent-cards", `${agent}.json`);
const AGENT_URI = `${BASE}/agent-cards/${agent}.json`;
const STATE_PATH = join(".data", "registry.chain.json");

/** Les agents de la marketplace qui existent vraiment on-chain. Versionne : c'est public. */
type ChainEntry = { tokenId: string; tokenAddress: string; agent: string; skills: string[] };
const state: ChainEntry[] = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : [];
const saveState = () => writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`);
const entry = () => state.find((e) => e.agent === agent);

const ownerFile = process.env.OWNER_KEY_FILE ?? "";
if (!ownerFile) throw new Error("OWNER_KEY_FILE : l'export du wallet proprietaire de l'agent");
const owner = accountFromExport(ownerFile);

const line = (k: string, v: string) => console.log(`  ${k.padEnd(14, ".")} ${v}`);

async function mint() {
  let e = entry();
  if (e) {
    line("deja frappe", `token ${e.tokenId} (${e.tokenAddress})`);
  } else {
    const before = await callTool<{ agents: { token_id: string }[] }>("agents_by_owner", { owner_account: owner.address });
    const known = new Set(before.agents.map((a) => String(a.token_id)));

    const built = await callTool<BuiltUpdate>("build_register", { sender: owner.address });
    const { txHash } = await sendContractUpdate(owner, built);
    line("register", explorerUrl(txHash));

    // Le token_id se lit via l'indexeur, qui peut avoir quelques blocs de retard.
    let tokenId: string | undefined;
    for (let i = 0; i < 20 && !tokenId; i++) {
      const after = await callTool<{ agents: { token_id: string }[] }>("agents_by_owner", { owner_account: owner.address });
      tokenId = after.agents.map((a) => String(a.token_id)).find((t) => !known.has(t));
      if (!tokenId) await new Promise((r) => setTimeout(r, 3000));
    }
    if (!tokenId) throw new Error(`frappe finalisee (${txHash}) mais token_id introuvable via l'indexeur`);

    const onChain = await callTool<{ token_address: string }>("agent_of", { token_id: Number(tokenId) });
    const skills = JSON.parse(readFileSync(join(".data", "registry.mock.json"), "utf8")).find(
      (r: { tokenId: string }) => r.tokenId === agent,
    )?.skills ?? ["eth-direction-4h"];
    e = { tokenId, tokenAddress: onChain.token_address, agent, skills };
    state.push(e);
    saveState();
    line("token", `${tokenId} (${e.tokenAddress})`);
  }

  // La carte : notre contenu, avec l'endpoint public, puis le badge officiel.
  const card = JSON.parse(readFileSync(CARD_PATH, "utf8"));
  const signingKey = card.xsignals?.signingKey ?? card.concordium?.signingKey;
  if (!signingKey) throw new Error(`${CARD_PATH} ne declare aucune cle de scellement`);
  card.xsignals = { signingKey };
  card.services = { ...card.services, signal: `${BASE}/api/signal` };
  card.url = AGENT_URI;

  const badged = await callTool<{ agent_card_json: string; metadata_hash_hex: string }>("build_agent_badge", {
    card_json: JSON.stringify(card),
    owner_account: owner.address,
    token_id: e.tokenId,
  });
  const json = badged.agent_card_json;
  const parsed = JSON.parse(json);
  if (parsed.xsignals?.signingKey !== signingKey) {
    throw new Error("le badge a supprime notre cle de scellement : on n'ecrit rien");
  }

  writeFileSync(CARD_PATH, json);
  const sha = createHash("sha256").update(readFileSync(CARD_PATH)).digest("hex");
  line("carte", `${CARD_PATH} (badge pose, sha256 ${sha.slice(0, 16)}...)`);
  if (badged.metadata_hash_hex !== sha) {
    throw new Error(`sha256 du MCP (${badged.metadata_hash_hex.slice(0, 16)}) != fichier ecrit (${sha.slice(0, 16)})`);
  }
  console.log(`\n  Prochaine etape : publier la carte a ${AGENT_URI}, puis  pin ${agent}\n`);
}

async function pin() {
  const e = entry();
  if (!e) throw new Error(`${agent} n'est pas encore frappe : lancer d'abord  mint ${agent}`);

  // On epingle l'empreinte des octets SERVIS, pas du fichier local : si le
  // deploiement les a alteres, mieux vaut le voir maintenant.
  const served = Buffer.from(await (await fetch(AGENT_URI, { cache: "no-store" })).arrayBuffer());
  const local = readFileSync(CARD_PATH);
  const sha = createHash("sha256").update(served).digest("hex");
  if (!served.equals(local)) throw new Error(`la carte servie a ${AGENT_URI} differe du fichier local : redeployer`);

  const built = await callTool<BuiltUpdate>("build_set_agent_uri", {
    token_id: Number(e.tokenId),
    agent_uri: AGENT_URI,
    metadata_hash_hex: sha,
    sender: owner.address,
  });
  const { txHash } = await sendContractUpdate(owner, built);
  line("setAgentURI", explorerUrl(txHash));
  line("epingle", `${AGENT_URI}  sha256 ${sha.slice(0, 16)}...`);
}

async function check() {
  const e = entry();
  if (!e) throw new Error(`${agent} n'est pas frappe`);
  const b = await callTool<{ badge_valid: boolean; checks: Record<string, boolean | string>; issues: unknown[] }>(
    "check_badge",
    { id: e.tokenAddress },
  );
  const checks = Object.entries(b.checks);
  for (const [k, v] of checks) line(k, v === true ? "ok" : v === false ? "ECHEC" : String(v));
  // Les entrees non booleennes (ex. badge_embedding: "extension") informent, elles ne testent rien.
  const tests = checks.filter(([, v]) => typeof v === "boolean");
  console.log(`\n  badge ${b.badge_valid ? "VALIDE" : "INVALIDE"}  (${tests.filter(([, v]) => v).length}/${tests.length} controles)`);
  if (b.issues?.length) console.log(`  problemes : ${JSON.stringify(b.issues)}`);
}

console.log(`\n  ${agent}  [${phase}]  proprietaire ${owner.address.slice(0, 12)}...\n`);
if (phase === "mint") await mint();
else if (phase === "pin") await pin();
else if (phase === "check") await check();
else console.log("  usage : register-onchain.ts <mint|pin|check> <agent>");
