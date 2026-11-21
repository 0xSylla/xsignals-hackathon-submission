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
  /**
   * Notre bloc. Il vit HORS du bloc `concordium` : l'outil officiel qui pose le
   * badge (build_agent_badge) supprime tout bloc `concordium` a la racine.
   */
  xsignals?: {
    /** Cle ed25519 autorisee a sceller pour cet agent. Engagee on-chain via le hash de la carte. */
    signingKey?: string;
    /**
     * Les tarifs, en CCD. Dans la carte, donc engages on-chain avec elle : un
     * acheteur les lit avant de payer, et le vendeur ne peut pas les changer en
     * douce -- il doit republier et reepingler sa carte.
     */
    pricing?: { perSignalCcd?: string; perMonthCcd?: string };
    /** Comment les signaux s'executent : voir execution.ts. Engage on-chain avec la carte. */
    execution?: { orderType?: "market" | "limit"; staleAtTargetPct?: number; staleAtStopPct?: number };
    /** Pour la presentation : l'actif et l'unite de temps de la strategie. */
    strategy?: { asset?: string; timeframe?: string };
    /** Backtest declare par le builder (non verifie), engage avec la carte. */
    backtest?: import("./backtest").Backtest & { source?: string };
  };
  /** Ancien emplacement de la cle, encore lu pour les cartes d'avant le badge. */
  concordium?: {
    chainId?: string;          // CAIP-2
    cis8004?: string;          // adresse du contrat du registre
    cis8?: string;
    ownerAccount?: string;
    /** Cle ed25519 autorisee a sceller pour cet agent. Engagee on-chain via le hash de la carte. */
    signingKey?: string;
  };
};

/**
 * Le compte proprietaire declare par une carte.
 *
 * Le badge officiel le range dans son extension, au format CAIP-10
 * ("ccd:<chaine>:<adresse>"), et supprime l'ancien bloc `concordium` : il faut
 * lire les deux, sinon une carte badgee semble n'avoir aucun proprietaire.
 */
export function ownerOfCard(card: AgentCard): string {
  const ext = (card as { capabilities?: { extensions?: { params?: { owner?: { account?: string } } }[] } })
    .capabilities?.extensions?.find((e) => e.params?.owner?.account);
  const caip = ext?.params?.owner?.account;
  if (caip) return caip.split(":").pop() ?? "";
  return card.concordium?.ownerAccount ?? "";
}

/** La cle de scellement declaree par une carte, ou qu'elle soit rangee. */
export function signingKeyOf(card: AgentCard): string | undefined {
  return card.xsignals?.signingKey ?? card.concordium?.signingKey;
}

export type RegistryEntry = {
  /** Notre identifiant d'agent ("omaha"). Stable entre les modes. */
  tokenId: string;
  agentUri: string;
  metadataHash: string;        // sha256 des octets bruts de la carte, grave on-chain
  ownerAccount: string;
  /** Present en mode chain : l'agent existe dans le registre CIS-8004. */
  onChain?: { tokenId: string; tokenAddress: string };
};

/** Les agents de la marketplace enregistres on-chain. Versionne : rien de secret. */
type ChainListing = { tokenId: string; tokenAddress: string; agent: string; skills: string[] };

/** Les agents annonces dans le registre pour un skill donne. */
export async function findAgents(skillId: string): Promise<RegistryEntry[]> {
  // Les agents inscrits en un geste existent toujours vraiment on-chain : ils
  // sont lus sur la chaine quel que soit le mode des agents de demo.
  const { listings } = await import("./store");
  const hosted = (await listings()) as ChainListing[];

  if (REGISTRY_MODE === "mock") {
    const fixture = join(process.cwd(), ".data", "registry.mock.json");
    const all = JSON.parse(readFileSync(fixture, "utf8")) as (RegistryEntry & { skills: string[] })[];
    const demo = skillId ? all.filter((a) => a.skills.includes(skillId)) : all;
    const known = new Set(demo.map((d) => d.tokenId));
    return [...demo, ...(await resolveOnChain(hosted.filter((h) => !known.has(h.agent)), skillId))];
  }

  /**
   * Notre liste dit QUELS agents font partie de la marketplace. La chaine dit
   * tout le reste -- proprietaire, URL de la carte, empreinte, statut -- et
   * c'est elle qui fait foi. Un agent revoque disparait du marche de lui-meme.
   */
  const listing = JSON.parse(
    readFileSync(join(process.cwd(), ".data", "registry.chain.json"), "utf8"),
  ) as ChainListing[];
  const known = new Set(listing.map((l) => l.agent));
  return resolveOnChain([...listing, ...hosted.filter((h) => !known.has(h.agent))], skillId);
}

async function resolveOnChain(listing: ChainListing[], skillId: string): Promise<RegistryEntry[]> {
  const wanted = skillId ? listing.filter((a) => a.skills.includes(skillId)) : listing;
  if (!wanted.length) return [];

  const { agentOf } = await import("./concordium-mcp");
  const entries = await Promise.all(
    wanted.map(async (a): Promise<RegistryEntry | null> => {
      // Un agent illisible ne doit pas faire tomber tout le marche.
      const on = await agentOf(a.tokenId).catch(() => null);
      if (!on || on.status !== "Active" || !on.agent_uri || !on.metadata_hash_hex) return null;
      return {
        tokenId: a.agent,
        agentUri: on.agent_uri,
        metadataHash: on.metadata_hash_hex,
        ownerAccount: on.owner_account,
        onChain: { tokenId: a.tokenId, tokenAddress: on.token_address },
      };
    }),
  );
  return entries.filter((e): e is RegistryEntry => e !== null);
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
