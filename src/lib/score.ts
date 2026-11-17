import { readFileSync } from "node:fs";
import { join } from "node:path";
import { candles, type Candle } from "./price";
import { plannedRR, riskUnit, type Signal } from "./signal";
import { load, mutate, type Outcome, type Resolution } from "./store";

/**
 * Le verdict, calcule par n'importe qui sans demander l'avis de personne.
 * Le prix de l'ETH est public, les signaux sont horodates : le score est une
 * soustraction. Rien a manipuler, pas de faux temoignages.
 */
export async function resolveDue(): Promise<Resolution[]> {
  const db = load();
  const done = new Set(db.resolutions.map((r) => r.commitment));
  const fresh: Resolution[] = [];

  for (const c of db.commitments) {
    if (done.has(c.commitment)) continue;

    const expiry = new Date(new Date(c.issuedAt).getTime() + c.horizonHours * 3_600_000);
    if (expiry > new Date()) continue;

    const revealed = db.sealed.find((s) => s.commitment === c.commitment);
    // Le contenu est stocke des l'emission, pas a la vente : une prediction
    // jamais vendue est donc jugee comme les autres. Un vendeur ne peut pas
    // soustraire ses mauvais signaux au bilan en refusant de les vendre.
    if (!revealed) continue;

    const sig = revealed.signal;
    // Les signaux emis avant l'ajout du stop n'ont pas d'unite de risque.
    // On ne leur en invente pas apres coup : ce serait exactement la triche
    // que ce produit interdit.
    if (sig.stopLoss === undefined || sig.takeProfit === undefined) continue;

    const bars = await candles(new Date(c.issuedAt), expiry);
    const verdict = walk(sig, bars);

    fresh.push({
      commitment: c.commitment,
      outcome: verdict.outcome,
      exitPrice: verdict.exitPrice,
      r: verdict.r,
      correct: verdict.r > 0,
      resolvedAt: new Date().toISOString(),
    });
  }

  if (fresh.length) mutate((d) => void d.resolutions.push(...fresh));
  return fresh;
}

/**
 * Lequel du stop ou de l'objectif a ete touche en premier.
 *
 * Quand les deux tombent dans la meme bougie, l'OHLC ne permet pas de trancher.
 * On suppose alors LE STOP D'ABORD. C'est la convention des backtests serieux,
 * et surtout : dans un marche dont tout l'argument est que le vendeur ne peut
 * pas arranger son bilan, il ne doit jamais profiter d'une ambiguite.
 */
function walk(sig: Signal, bars: Candle[]): { outcome: Outcome; exitPrice: number; r: number } {
  const risk = riskUnit(sig);
  const long = sig.direction === "LONG";

  for (const bar of bars) {
    const hitStop = long ? bar.low <= sig.stopLoss : bar.high >= sig.stopLoss;
    const hitTarget = long ? bar.high >= sig.takeProfit : bar.low <= sig.takeProfit;

    if (hitStop) return { outcome: "stop", exitPrice: sig.stopLoss, r: -1 };
    if (hitTarget) return { outcome: "target", exitPrice: sig.takeProfit, r: plannedRR(sig) };
  }

  // Ni l'un ni l'autre avant l'expiration : on cloture au marche.
  const last = bars.length ? bars[bars.length - 1].close : sig.entry;
  const moved = long ? last - sig.entry : sig.entry - last;
  return { outcome: "expired", exitPrice: last, r: risk === 0 ? 0 : moved / risk };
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
 */
/**
 * R = l'unite de risque du trade, soit |entry - stop|.
 *
 * C'est la seule definition qui ait cours chez les traders, et elle rend deux
 * vendeurs comparables : un trade gagne rapporte +RR, un trade perdu coute -1R,
 * quel que soit le prix de l'actif. Un taux de reussite seul ne dit rien -- on
 * peut avoir raison neuf fois sur dix et perdre de l'argent sur la dixieme.
 */
export type OwnerScore = {
  ownerAccount: string;
  agents: string[];
  resolved: number;
  hits: number;
  rate: number | null;
  /** Somme des R. Positif = la strategie a gagne du terrain. */
  totalR: number;
  /** Esperance : ce que rapporte une prediction en moyenne. */
  avgR: number | null;
};

type Entry = { tokenId: string; ownerAccount: string };

function registryEntries(): Entry[] {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), ".data", "registry.mock.json"), "utf8"));
  } catch {
    return [];
  }
}

/** agentId (token_id) -> compte proprietaire. En mode chain, c'est le registre qui le dit. */
function ownerOf(agentId: string, entries: Entry[]): string {
  return entries.find((e) => e.tokenId === agentId)?.ownerAccount ?? `inconnu:${agentId}`;
}

export function scoreboard(): OwnerScore[] {
  const db = load();
  const entries = registryEntries();
  const byOwner = new Map<
    string,
    { agents: Set<string>; resolved: number; hits: number; totalR: number }
  >();

  // On inscrit d'abord tous les agents connus, meme sans signal echu : un
  // operateur ne doit pas disparaitre du tableau en cessant de publier.
  for (const e of entries) {
    const row = byOwner.get(e.ownerAccount) ?? {
      agents: new Set<string>(),
      resolved: 0,
      hits: 0,
      totalR: 0,
    };
    row.agents.add(e.tokenId);
    byOwner.set(e.ownerAccount, row);
  }

  for (const r of db.resolutions) {
    const c = db.commitments.find((x) => x.commitment === r.commitment);
    if (!c) continue;
    const owner = ownerOf(c.agentId, entries);
    const row = byOwner.get(owner) ?? {
      agents: new Set<string>(),
      resolved: 0,
      hits: 0,
      totalR: 0,
    };
    row.agents.add(c.agentId);
    row.resolved += 1;
    if (r.correct) row.hits += 1;

    // Le R se recalcule depuis le signal revele et le prix a l'echeance :
    // rien a migrer dans les resolutions deja ecrites.
    row.totalR += r.r;
    byOwner.set(owner, row);
  }

  return [...byOwner.entries()].map(([ownerAccount, { agents, resolved, hits, totalR }]) => ({
    ownerAccount,
    agents: [...agents].sort(),
    resolved,
    hits,
    rate: resolved ? hits / resolved : null,
    totalR,
    avgR: resolved ? totalR / resolved : null,
  }));
}

/** Le bilan de l'humain derriere un agent donne -- ce que l'acheteur doit consulter. */
export function scoreForAgent(agentId: string): OwnerScore | null {
  const owner = ownerOf(agentId, registryEntries());
  return scoreboard().find((s) => s.ownerAccount === owner) ?? null;
}
