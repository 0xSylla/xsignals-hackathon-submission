import { findAgents } from "./registry";
import { snapshot, type Db, type Resolution } from "./store";
import { refreshTrades, type OpenTrade } from "./trades";

/**
 * Le verdict, calcule par n'importe qui sans demander l'avis de personne.
 * Le prix de l'ETH est public, les signaux sont horodates : le score est une
 * soustraction. Rien a manipuler, pas de faux temoignages.
 *
 * Un trade se termine quand son stop ou son objectif est touche, pas a une
 * heure fixe. Cette passe constate ceux qui viennent de se terminer et les
 * ecrit au bilan ; la vente et la page du marche font de meme a chaque visite.
 */
export async function resolveDue(): Promise<Resolution[]> {
  return (await refreshTrades()).resolved;
}

/**
 * LE POINT CRITIQUE : le score est tenu par COMPTE PROPRIETAIRE, pas par agent.
 *
 * Un humain verifie ne peut pas obtenir une deuxieme identite -- mais rien ne
 * l'empeche d'enregistrer cinquante agents sous la meme. S'il suffisait
 * d'abandonner un NFT d'agent pour repartir avec un casier vierge, toute la
 * promesse du projet tomberait.
 *
 * Donc : on rattache le bilan a l'humain, et un agent neuf herite du passe de
 * son operateur. C'est ca qui rend la reputation reellement non-jetable.
 *
 * R = l'unite de risque du trade, soit |entry - stop|. Un trade gagne rapporte
 * +RR, un trade perdu coute -1R, quel que soit le prix de l'actif. Un taux de
 * reussite seul ne dit rien -- on peut avoir raison neuf fois sur dix et perdre
 * de l'argent sur la dixieme.
 */
export type OwnerScore = {
  ownerAccount: string;
  agents: string[];
  resolved: number;
  hits: number;
  rate: number | null;
  /** Somme des R des trades termines. */
  totalR: number;
  /** Esperance : ce que rapporte un trade termine en moyenne. */
  avgR: number | null;
  /**
   * Les trades encore ouverts, et ce qu'ils valent au prix du moment. Sans ca,
   * un perdant qu'on laisse courir resterait invisible jusqu'a son stop.
   */
  open: number;
  unrealizedR: number;
};

type Entry = { tokenId: string; ownerAccount: string };

/**
 * @param entries agent -> proprietaire, tel que le registre le dit.
 * @param open    les trades ouverts (refreshTrades), pour le latent.
 */
export function scoreboard(db: Db, entries: Entry[], open: OpenTrade[] = []): OwnerScore[] {
  const ownerOf = (agentId: string) => entries.find((e) => e.tokenId === agentId)?.ownerAccount ?? `unknown:${agentId}`;
  type Row = { agents: Set<string>; resolved: number; hits: number; totalR: number; open: number; unrealizedR: number };
  const byOwner = new Map<string, Row>();
  const row = (owner: string) => {
    const r = byOwner.get(owner) ?? { agents: new Set<string>(), resolved: 0, hits: 0, totalR: 0, open: 0, unrealizedR: 0 };
    byOwner.set(owner, r);
    return r;
  };

  // Tous les agents connus d'abord : un operateur ne disparait pas du tableau
  // en cessant de publier.
  for (const e of entries) row(e.ownerAccount).agents.add(e.tokenId);

  for (const r of db.resolutions) {
    const c = db.commitments.find((x) => x.commitment === r.commitment);
    // Un ordre limit jamais rempli n'a pas ete un trade : hors bilan.
    if (!c || r.outcome === "unfilled") continue;
    const w = row(ownerOf(c.agentId));
    w.agents.add(c.agentId);
    w.resolved += 1;
    if (r.correct) w.hits += 1;
    w.totalR += r.r;
  }

  for (const t of open) {
    // Un limit pas encore rempli n'engage rien.
    if (t.state.phase !== "open") continue;
    const w = row(ownerOf(t.commitment.agentId));
    w.open += 1;
    w.unrealizedR += t.state.unrealizedR;
  }

  return [...byOwner.entries()].map(([ownerAccount, w]) => ({
    ownerAccount,
    agents: [...w.agents].sort(),
    resolved: w.resolved,
    hits: w.hits,
    rate: w.resolved ? w.hits / w.resolved : null,
    totalR: w.totalR,
    avgR: w.resolved ? w.totalR / w.resolved : null,
    open: w.open,
    unrealizedR: w.unrealizedR,
  }));
}

/** Le bilan de l'humain derriere un agent donne -- ce que l'acheteur doit consulter. */
export async function scoreForAgent(agentId: string): Promise<OwnerScore | null> {
  const entries = await findAgents("");
  const owner = entries.find((e) => e.tokenId === agentId)?.ownerAccount;
  if (!owner) return null;
  const db = await snapshot();
  const { open } = await refreshTrades(db);
  return scoreboard(await snapshot(), entries, open).find((s) => s.ownerAccount === owner) ?? null;
}
