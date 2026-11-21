/**
 * Prepare l'enregistrement d'un agent dans le registre CIS-8004.
 *
 * Etape 1 du flow officiel ("build_agent_card") : produire la carte et son
 * sha256. On le fait en local pour avoir la carte prete AVANT le 19 novembre.
 * Les etapes 2 a 5 passent par les outils MCP de Concordium.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ownerOfCard } from "../src/lib/registry";

const AGENTS = [
  { tokenId: "omaha", file: "omaha.json", badged: true, skills: ["eth-direction-4h"] },
  { tokenId: "oracle-1", file: "oracle-1.json", badged: true, skills: ["eth-direction-4h"] },
  { tokenId: "fastalpha", file: "fastalpha.json", badged: false, skills: ["eth-direction-4h"] },
];

/**
 * L'URL publique du deploiement. L'endpoint d'un agent et l'adresse de sa
 * carte en dependent, et ces deux valeurs entrent dans le hash grave on-chain.
 * Les fixer APRES l'enregistrement casserait la correspondance, donc on les
 * ecrit avant de calculer quoi que ce soit.
 */
const BASE = (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");

const registry = AGENTS.map((a) => {
  const path = join("public", "agent-cards", a.file);

  // On met l'endpoint a jour AVANT de hasher : le hash doit couvrir les octets
  // reellement servis, pas une version intermediaire.
  if (BASE) {
    const current = JSON.parse(readFileSync(path, "utf8"));
    const wanted = `${BASE}/api/signal`;
    if (current.services?.signal !== wanted) {
      current.services = { ...current.services, signal: wanted };
      writeFileSync(path, `${JSON.stringify(current, null, 2)}
`);
    }
  }

  const raw = readFileSync(path);
  const metadataHash = createHash("sha256").update(raw).digest("hex");
  const card = JSON.parse(raw.toString("utf8"));

  console.log(`\n  ${card.name}`);
  console.log(`  fichier ........ ${path}`);
  console.log(`  endpoint ....... ${card.services?.signal}`);
  console.log(`  metadata_hash .. ${metadataHash}`);
  console.log(`  humain verifie . ${a.badged ? "OUI" : "NON (c'est voulu : c'est le cas negatif de la demo)"}`);

  return {
    tokenId: a.tokenId,
    agentUri: BASE ? `${BASE}/agent-cards/${a.file}` : `file:./public/agent-cards/${a.file}`,
    metadataHash,
    // Le badge officiel range le proprietaire dans son extension : on lit les deux formes.
    ownerAccount: ownerOfCard(card),
    skills: a.skills,
  };
});

writeFileSync(join(".data", "registry.mock.json"), JSON.stringify(registry, null, 2));
writeFileSync(
  join(".data", "badges.mock.json"),
  JSON.stringify(
    AGENTS.filter((a) => a.badged).map(
      (a) => registry.find((r) => r.tokenId === a.tokenId)!.ownerAccount,
    ),
    null,
    2,
  ),
);

console.log(`
  Fixtures mock ecrites. Le flow complet tourne des maintenant en local.

  Pour passer en reel (a partir du 19 novembre) :
    1. heberger chaque carte a une URL publique qui sert EXACTEMENT ces octets
       (public/ sur Vercel suffit : https://<deploiement>/agent-cards/<fichier>)
    2. outil MCP  build_register   -> agent_uri + metadata_hash_hex + compte
    3. signer la transaction avec le wallet Concordium  -> on recoit le token_id
    4. outil MCP  verify_agent_card -> doit renvoyer  match: true
    5. remettre le token_id dans AGENT_TOKEN_ID (.env) et passer XSIGNALS_MODE=chain

  Attention : si tu modifies une carte apres l'enregistrement, son hash change
  et elle ne correspond plus a celui grave on-chain. Il faut alors appeler
  build_set_agent_uri pour mettre les deux a jour.
`);
