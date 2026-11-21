import { candles } from "./price";
import type { Signal } from "./signal";
import type { Db, Resolution } from "./store";
import type { OpenTrade } from "./trades";

/**
 * Le bilan live d'un agent, tel qu'on l'affiche : uniquement des trades scelles
 * on-chain avant le mouvement, et juges sur les bougies publiques.
 *
 * Les chiffres sont en R (le risque du trade) : comparables d'un agent a
 * l'autre, quel que soit le prix de l'actif.
 */
export type ClosedTrade = {
  commitment: string;
  issuedAt: string;
  closedAt: string;
  signal: Signal;
  outcome: Resolution["outcome"];
  r: number;
  txHash: string | null;
};

export type LiveRecord = {
  closed: number;
  open: number;
  /** Ordres limit en attente : pas encore des trades. */
  pending: number;
  wins: number;
  winRate: number | null;
  totalR: number;
  avgR: number | null;
  /** Pire chute de la courbe des trades clos, en R (negatif ou 0). */
  maxDrawdownR: number;
  unrealizedR: number;
  firstSignalAt: string | null;
  daysLive: number;
  perDay: number | null;
  /** R cumule apres chaque trade clos, dans l'ordre de cloture. */
  curve: { t: string; r: number }[];
  trades: ClosedTrade[];
};

/** Seuils sous lesquels un Sharpe serait du bruit : on ne l'affiche pas. */
export const SHARPE_MIN = { days: 30, closed: 20 };
/** Convention pour passer de R a un rendement : 1R = 1 % du capital. */
export const RISK_PER_TRADE = 0.01;

export function liveRecord(db: Db, agentIds: string[], open: OpenTrade[]): LiveRecord {
  const ids = new Set(agentIds);
  const mine = db.commitments.filter((c) => ids.has(c.agentId)).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
  const res = new Map(db.resolutions.map((r) => [r.commitment, r]));

  const trades: ClosedTrade[] = [];
  for (const c of mine) {
    const r = res.get(c.commitment);
    const sealed = db.sealed.find((s) => s.commitment === c.commitment);
    // Un limit jamais rempli n'a pas ete un trade.
    if (!r || !sealed || r.outcome === "unfilled") continue;
    trades.push({ commitment: c.commitment, issuedAt: c.issuedAt, closedAt: r.closedAt ?? r.resolvedAt, signal: sealed.signal, outcome: r.outcome, r: r.r, txHash: c.txHash });
  }
  trades.sort((a, b) => a.closedAt.localeCompare(b.closedAt));

  const running = open.filter((t) => ids.has(t.commitment.agentId));
  const openTrades = running.filter((t) => t.state.phase === "open");
  const wins = trades.filter((t) => t.r > 0).length;
  const totalR = trades.reduce((a, t) => a + t.r, 0);

  let run = 0, peak = 0, maxDrawdownR = 0;
  const curve = trades.map((t) => {
    run += t.r;
    peak = Math.max(peak, run);
    maxDrawdownR = Math.min(maxDrawdownR, run - peak);
    return { t: t.closedAt, r: run };
  });

  const first = mine[0]?.issuedAt ?? null;
  const daysLive = first ? (Date.now() - new Date(first).getTime()) / 86_400_000 : 0;
  return {
    closed: trades.length,
    open: openTrades.length,
    pending: running.length - openTrades.length,
    wins,
    winRate: trades.length ? wins / trades.length : null,
    totalR,
    avgR: trades.length ? totalR / trades.length : null,
    maxDrawdownR,
    unrealizedR: openTrades.reduce((a, t) => a + (t.state.phase === "open" ? t.state.unrealizedR : 0), 0),
    firstSignalAt: first,
    daysLive,
    perDay: mine.length > 1 && daysLive >= 1 ? mine.length / daysLive : null,
    curve,
    trades,
  };
}

export type Sharpe = { value: number; days: number } | { value: null; reason: string };

/**
 * Le Sharpe annualise, sur la courbe de capital JOURNALIERE.
 *
 * Convention, affichee avec le chiffre : 1R = 1 % du capital. Chaque jour, on
 * valorise tous les trades -- clos a leur resultat, ouverts au prix de cloture
 * du jour -- pour qu'un perdant qu'on laisse courir pese aussi. Puis
 * moyenne / ecart-type des rendements journaliers x racine(365) : la crypto cote
 * tous les jours.
 *
 * En dessous de SHARPE_MIN, le chiffre serait du bruit (trois bonnes semaines
 * font un Sharpe de 4) : on ne le donne pas.
 */
export async function sharpeOf(db: Db, rec: LiveRecord, agentIds: string[]): Promise<Sharpe> {
  if (rec.daysLive < SHARPE_MIN.days || rec.closed < SHARPE_MIN.closed) {
    return {
      value: null,
      reason: `needs ${SHARPE_MIN.days} days and ${SHARPE_MIN.closed} closed trades (now ${Math.floor(rec.daysLive)} d, ${rec.closed})`,
    };
  }
  const ids = new Set(agentIds);
  const start = new Date(rec.firstSignalAt!);
  start.setUTCHours(0, 0, 0, 0);
  const daily = await candles(start, new Date(), "ETHUSDT", "1d");
  const res = new Map(db.resolutions.map((r) => [r.commitment, r]));
  const book = db.commitments
    .filter((c) => ids.has(c.agentId))
    .flatMap((c) => {
      const s = db.sealed.find((x) => x.commitment === c.commitment)?.signal;
      const r = res.get(c.commitment);
      if (!s || r?.outcome === "unfilled") return [];
      return [{ s, from: new Date(c.issuedAt).getTime(), until: r ? new Date(r.closedAt ?? r.resolvedAt).getTime() : Infinity, final: r?.r ?? null }];
    });

  // Valeur du portefeuille (en R) a la cloture de chaque jour.
  const marks = daily.map((d) => {
    const at = d.openTime + 86_400_000;
    return book.reduce((sum, t) => {
      if (t.from > at) return sum;
      if (t.until <= at && t.final !== null) return sum + t.final;
      const sign = t.s.direction === "LONG" ? 1 : -1;
      return sum + (sign * (d.close - t.s.entry)) / Math.abs(t.s.entry - t.s.stopLoss);
    }, 0);
  });
  const rets = marks.slice(1).map((m, i) => (m - marks[i]) * RISK_PER_TRADE);
  if (rets.length < 2) return { value: null, reason: "not enough days" };
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  if (sd === 0) return { value: null, reason: "no variation" };
  return { value: (mean / sd) * Math.sqrt(365), days: rets.length };
}
