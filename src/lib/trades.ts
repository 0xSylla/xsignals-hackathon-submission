import { DEFAULT_EXECUTION, tradeState, type Execution, type TradeState } from "./execution";
import { candles } from "./price";
import type { Signal } from "./signal";
import { addResolution, commitments, sealedOf, snapshot, type Commitment, type Db, type Resolution } from "./store";

/**
 * L'etat des trades, tenu a jour a la demande.
 *
 * Un trade n'a plus d'echeance : il se termine quand son stop ou son objectif
 * est touche. On le constate des qu'on le regarde -- a la vente, sur la page du
 * marche, par le cron -- et on l'ecrit au bilan a ce moment-la. Une fois ecrit,
 * c'est definitif (hsetnx) : la premiere constatation gagne.
 */

/** L'execution engagee pour CET engagement, telle qu'elle etait a l'emission. */
export function executionOfCommitment(c: Commitment): Execution {
  // Un engagement d'avant le modele prix-seul garde son echeance.
  const legacy = c.staleAtTargetPct === undefined && c.horizonHours !== undefined;
  return {
    orderType: c.orderType ?? "market",
    staleAtTargetPct: c.staleAtTargetPct ?? DEFAULT_EXECUTION.staleAtTargetPct,
    staleAtStopPct: c.staleAtStopPct ?? DEFAULT_EXECUTION.staleAtStopPct,
    ...(legacy ? { legacyHorizonHours: c.horizonHours } : {}),
  };
}

const cache = new Map<string, { at: number; state: TradeState }>();
const FRESH_MS = 15_000;

/** L'etat d'un trade maintenant, depuis les bougies publiques. */
export async function stateOf(c: Commitment, signal: Signal): Promise<TradeState> {
  const hit = cache.get(c.commitment);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.state;
  const issuedAt = new Date(c.issuedAt).getTime();
  const bars = await candles(new Date(issuedAt), new Date());
  const state = tradeState(signal, executionOfCommitment(c), bars, issuedAt, c.referencePrice);
  cache.set(c.commitment, { at: Date.now(), state });
  return state;
}

async function record(c: Commitment, state: Extract<TradeState, { phase: "closed" | "cancelled" }>): Promise<Resolution | null> {
  const at = new Date().toISOString();
  const resolution: Resolution =
    state.phase === "closed"
      ? { commitment: c.commitment, outcome: state.outcome, exitPrice: state.exitPrice, r: state.r, correct: state.r > 0, resolvedAt: at, closedAt: new Date(state.closedAt).toISOString() }
      // Un limit jamais rempli n'a pas ete un trade : ni gagne ni perdu, hors bilan.
      : { commitment: c.commitment, outcome: "unfilled", exitPrice: 0, r: 0, correct: false, resolvedAt: at };
  return (await addResolution(resolution)) ? resolution : null;
}

export type OpenTrade = { commitment: Commitment; signal: Signal; state: Extract<TradeState, { phase: "pending" | "open" }> };

/**
 * Passe sur tous les trades non encore tranches : ecrit ceux qui viennent de se
 * terminer, et renvoie ceux qui sont encore ouverts.
 */
export async function refreshTrades(db?: Db): Promise<{ resolved: Resolution[]; open: OpenTrade[] }> {
  const d = db ?? (await snapshot());
  const done = new Set(d.resolutions.map((r) => r.commitment));
  const resolved: Resolution[] = [];
  const open: OpenTrade[] = [];
  for (const c of d.commitments) {
    if (done.has(c.commitment)) continue;
    const sealed = d.sealed.find((s) => s.commitment === c.commitment);
    // Sans stop ni objectif, pas d'unite de risque : on n'en invente pas apres coup.
    if (!sealed || sealed.signal.stopLoss === undefined || sealed.signal.takeProfit === undefined) continue;
    const state = await stateOf(c, sealed.signal).catch(() => null);
    if (!state) continue;
    if (state.phase === "closed" || state.phase === "cancelled") {
      const r = await record(c, state);
      if (r) resolved.push(r);
    } else {
      open.push({ commitment: c, signal: sealed.signal, state });
    }
  }
  return { resolved, open };
}

export type ForSale =
  | { kind: "sellable"; commitment: Commitment; signal: Signal }
  /** Des trades ouverts, mais aucun encore vendable. `latest` : le plus recent d'entre eux. */
  | { kind: "stale"; reason: string; commitment: Commitment; signal: Signal }
  | { kind: "none" };

/** Le signal a vendre pour un agent : le plus recent encore vendable. */
export async function forSale(agentId: string, resolvedIds?: Set<string>): Promise<ForSale> {
  const done = resolvedIds ?? new Set((await snapshot()).resolutions.map((r) => r.commitment));
  const mine = (await commitments())
    .filter((c) => c.agentId === agentId && !done.has(c.commitment))
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  let stale: { reason: string; commitment: Commitment; signal: Signal } | null = null;
  for (const c of mine) {
    const sealed = await sealedOf(c.commitment);
    if (!sealed) continue;
    const state = await stateOf(c, sealed.signal);
    if (state.phase === "closed" || state.phase === "cancelled") {
      await record(c, state);
      continue;
    }
    if (state.phase === "pending") return { kind: "sellable", commitment: c, signal: sealed.signal };
    if (state.phase === "open") {
      if (state.sellable) return { kind: "sellable", commitment: c, signal: sealed.signal };
      stale ??= { reason: state.staleReason ?? "stale", commitment: c, signal: sealed.signal };
    }
  }
  return stale ? { kind: "stale", ...stale } : { kind: "none" };
}
