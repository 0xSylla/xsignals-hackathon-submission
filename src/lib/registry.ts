import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REGISTRY_MODE, notImplementedOnChain } from "./mode";

/** Agent Card au format ERC-8004, telle que decrite dans les docs Concordium. */
export type AgentCard = {
  name: string;
  description: string;
  skills: { id: string; name: string; description: string; tags?: string[] }[];
  provider?: { organization?: string; url?: string };
  services?: Record<string, string>;
  concordium?: {
    chainId?: string;          // CAIP-2
    cis8004?: string;          // adresse du contrat du registre
    cis8?: string;
    ownerAccount?: string;
    /** Cle ed25519 autorisee a sceller pour cet agent. Engagee on-chain via le hash de la carte. */
    signingKey?: string;
  };
};

export type RegistryEntry = {
  tokenId: string;
  agentUri: string;
  metadataHash: string;        // sha256 des octets bruts de la carte, grave on-chain
  ownerAccount: string;
};

/** Les agents annonces dans le registre pour un skill donne. */
export async function findAgents(skillId: string): Promise<RegistryEntry[]> {
  if (REGISTRY_MODE === "mock") {
    const fixture = join(process.cwd(), ".data", "registry.mock.json");
    const all = JSON.parse(readFileSync(fixture, "utf8")) as (RegistryEntry & { skills: string[] })[];
    return skillId ? all.filter((a) => a.skills.includes(skillId)) : all;
  }
  // TODO [chain] : lire le contrat CIS-8004 (index CIS8004_INDEX) et lister les
  // NFT d'agents, puis filtrer sur le skill declare dans chaque Agent Card.
  notImplementedOnChain("findAgents (lecture du registre CIS-8004)");
}

/** Recupere la carte a son agent_uri, en gardant les OCTETS BRUTS. */
export async function fetchAgentCard(
  agentUri: string,
): Promise<{ card: AgentCard; rawHash: string }> {
  if (REGISTRY_MODE === "mock" && agentUri.startsWith("file:")) {
    const raw = readFileSync(agentUri.replace("file:", ""));
    return { card: JSON.parse(raw.toString("utf8")) as AgentCard, rawHash: sha256(raw) };
  }
  const res = await fetch(agentUri);
  if (!res.ok) throw new Error(`agent card injoignable: HTTP ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  return { card: JSON.parse(raw.toString("utf8")) as AgentCard, rawHash: sha256(raw) };
}

/**
 * Le controle anti-substitution.
 *
 * Sans lui, un agent peut s'enregistrer avec une carte honnete, puis remplacer
 * discretement le fichier par autre chose. Le hash grave on-chain au moment de
 * l'enregistrement ne bougerait pas -- donc une carte qui ne correspond plus au
 * hash est la preuve qu'elle a ete changee apres coup.
 *
 * Les docs precisent que l'URL doit servir EXACTEMENT les octets enregistres :
 * on hash donc les octets bruts, jamais le JSON re-serialise.
 */
export function verifyCardHash(rawHash: string, onChainHash: string): boolean {
  return rawHash.toLowerCase() === onChainHash.toLowerCase().replace(/^0x/, "");
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}
