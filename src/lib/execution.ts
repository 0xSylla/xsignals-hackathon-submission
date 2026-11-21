import type { Candle } from "./price";
import { plannedRR, riskUnit, type Signal } from "./signal";

/**
 * Comment les signaux d'un agent s'executent, choisi par le builder a la
 * construction et ecrit dans sa carte -- donc engage on-chain avec elle, comme
 * ses prix. L'acheteur le lit avant de payer ; le builder ne peut pas le
 * changer en douce.
 *
 *   orderType         market : on entre au prix du moment ; l'entree annoncee
 *                     doit etre ce prix-la, a une tolerance pres.
 *                     limit : un ordre en attente, a un meilleur prix. Il ne
 *                     compte que s'il est rempli.
 *   staleAtTargetPct  le signal cesse d'etre vendu quand le prix a fait ce
 *                     pourcentage du chemin entre l'entree et l'objectif...
 *   staleAtStopPct    ...ou ce pourcentage du chemin vers le stop.
 *
 * Pas de minuterie : un trade vit jusqu'a ce que son stop ou son objectif soit
 * touche. C'est la qu'il entre au bilan, et que son contenu devient public.
 */
export type OrderType = "market" | "limit";
export type Execution = {
  orderType: OrderType;
  staleAtTargetPct: number;
  staleAtStopPct: number;
  /**
   * Seulement pour les engagements d'avant ce modele, qui portaient une
   * echeance : ils sont toujours clotures au marche a cette echeance.
   */
  legacyHorizonHours?: number;
};

export const BOUNDS = {
  stalePct: { min: 5, max: 50 },
  /** Ecart tolere entre l'entree d'un ordre market et le prix de reference (spot vs perp, latence). */
  marketTolerance: 0.005,
  /** Un ordre limit plus loin que ca du marche n'est pas un signal, c'est un voeu. */
  limitMaxDistance: 0.05,
  /**
   * Stop et objectif au plus a cette distance de l'entree. Sans plafond, un
   * stop a -40 % garderait un trade perdant ouvert des mois, hors du bilan.
   */
  maxLevelDistance: 0.1,
} as const;

export const DEFAULT_EXECUTION: Execution = { orderType: "market", staleAtTargetPct: 30, staleAtStopPct: 50 };

/** Valide une execution saisie par un builder. Leve une Error au message lisible. */
export function parseExecution(input: { orderType?: unknown; staleAtTargetPct?: unknown; staleAtStopPct?: unknown }): Execution {
  const orderType = input.orderType ?? DEFAULT_EXECUTION.orderType;
  if (orderType !== "market" && orderType !== "limit") throw new Error('orderType must be "market" or "limit"');
  const pct = (v: unknown, fallback: number, what: string) => {
    const n = Number(v ?? fallback);
    const { min, max } = BOUNDS.stalePct;
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${what} must be a whole percentage, ${min} to ${max}`);
    return n;
  };
  return {
    orderType,
    staleAtTargetPct: pct(input.staleAtTargetPct, DEFAULT_EXECUTION.staleAtTargetPct, "staleAtTargetPct"),
    staleAtStopPct: pct(input.staleAtStopPct, DEFAULT_EXECUTION.staleAtStopPct, "staleAtStopPct"),
  };
}

/** En une ligne, pour le message que le builder signe et pour les acheteurs. */
export function describeExecution(e: Execution): string {
  const entry = e.orderType === "market" ? "market entry" : "limit entry";
  return `${entry}; no longer sold once the price has gone ${e.staleAtTargetPct}% of the way to the target or ${e.staleAtStopPct}% of the way to the stop; closed when the stop or target is hit`;
}

/** L'execution d'un agent. Les cartes d'avant ce reglage n'en ont pas : les valeurs par defaut. */
export function executionOf(card: { xsignals?: { execution?: Record<string, unknown> } }): Execution {
  const e = card.xsignals?.execution;
  return e ? parseExecution(e) : { ...DEFAULT_EXECUTION };
}

/**
 * Le controle a l'emission : le signal doit etre un trade qui pouvait exister.
 *
 * Sans lui, un builder annonce "LONG entree 1400, objectif 1450" quand l'ETH
 * vaut 1500 : la premiere bougie touche l'objectif, et le bilan s'offre +5R
 * pour un trade impossible. Renvoie un message d'erreur, ou null.
 */
export function checkAtIssue(sig: Signal, exec: Execution, price: number): string | null {
  const nums = [sig.entry, sig.stopLoss, sig.takeProfit, sig.confidence];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return "entry, stopLoss, takeProfit and confidence must be numbers";
  if (sig.direction !== "LONG" && sig.direction !== "SHORT") return 'direction must be "LONG" or "SHORT"';
  if (sig.confidence > 1) return "confidence must be between 0 and 1";

  const long = sig.direction === "LONG";
  const ordered = long ? sig.stopLoss < sig.entry && sig.entry < sig.takeProfit : sig.takeProfit < sig.entry && sig.entry < sig.stopLoss;
  if (!ordered) return long ? "a LONG needs stopLoss < entry < takeProfit" : "a SHORT needs takeProfit < entry < stopLoss";

  const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
  const max = BOUNDS.maxLevelDistance;
  const toStop = Math.abs(sig.entry - sig.stopLoss) / sig.entry;
  const toTarget = Math.abs(sig.takeProfit - sig.entry) / sig.entry;
  if (toStop > max) return `stopLoss is ${pct(toStop)} from entry (max ${pct(max)})`;
  if (toTarget > max) return `takeProfit is ${pct(toTarget)} from entry (max ${pct(max)})`;

  const gap = (sig.entry - price) / price;
  if (exec.orderType === "market") {
    if (Math.abs(gap) > BOUNDS.marketTolerance) {
      return `market order: entry ${sig.entry} is ${pct(Math.abs(gap))} from the reference price ${price} (max ${pct(BOUNDS.marketTolerance)}). Send the price you would actually get now.`;
    }
    const targetPassed = long ? price >= sig.takeProfit : price <= sig.takeProfit;
    const stopPassed = long ? price <= sig.stopLoss : price >= sig.stopLoss;
    if (targetPassed || stopPassed) return `the reference price ${price} is already beyond the ${targetPassed ? "target" : "stop"}`;
  } else {
    // Un limit attend un prix meilleur que le marche : en dessous pour un LONG,
    // au-dessus pour un SHORT. La tolerance couvre l'ecart entre places.
    const wrongSide = long ? gap > BOUNDS.marketTolerance : gap < -BOUNDS.marketTolerance;
    if (wrongSide) return `limit ${sig.direction}: entry must be ${long ? "at or below" : "at or above"} the market (${price}); use a market order to enter now`;
    if (Math.abs(gap) > BOUNDS.limitMaxDistance) {
      return `limit order: entry ${sig.entry} is ${pct(Math.abs(gap))} from the market (max ${pct(BOUNDS.limitMaxDistance)})`;
    }
  }
  return null;
}

/** Ou en est un trade, a partir des bougies depuis son emission. */
export type TradeState =
  /** Un limit pas encore rempli. */
  | { phase: "pending"; sellable: true }
  /** Un limit que le marche a laisse derriere lui : jamais un trade, hors bilan. */
  | { phase: "cancelled"; reason: string }
  /** En cours. Vendable tant que le prix n'a pas fait trop de chemin. */
  | { phase: "open"; sellable: boolean; staleReason?: string; lastPrice: number; unrealizedR: number }
  /** closedAt : fin de la bougie qui a tranche, en ms. */
  | { phase: "closed"; outcome: "target" | "stop" | "expired"; exitPrice: number; r: number; closedAt: number };

/**
 * Le trade, bougie par bougie.
 *
 * `reference` est le prix du marche a l'emission : un limit est annule si le
 * prix part vers l'objectif sans l'avoir rempli -- de `staleAtTargetPct` du
 * chemin entre ce prix et l'objectif. Le trade s'est fait sans lui.
 *
 * Quand le stop et l'objectif tombent dans la meme bougie, l'OHLC ne dit pas
 * lequel est venu en premier : on suppose LE STOP. Et sur la bougie ou un limit
 * se remplit, seul le stop compte -- on ne sait pas si l'objectif a ete touche
 * avant ou apres l'entree. Le doute ne profite jamais au builder.
 */
export function tradeState(sig: Signal, exec: Execution, bars: Candle[], issuedAt: number, reference?: number): TradeState {
  const long = sig.direction === "LONG";
  const up = (x: number) => (long ? x : -x); // positif = dans le sens du trade

  // --- 1. le remplissage --------------------------------------------------
  let start = 0;
  if (exec.orderType === "limit") {
    const ref = reference ?? sig.entry;
    const cancelAt = ref + (sig.takeProfit - ref) * (exec.staleAtTargetPct / 100);
    let filled = -1;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      if (long ? b.low <= sig.entry : b.high >= sig.entry) { filled = i; break; }
      if (long ? b.high >= cancelAt : b.low <= cancelAt) {
        return { phase: "cancelled", reason: "the price moved toward the target without filling the order" };
      }
    }
    if (filled < 0) return { phase: "pending", sellable: true };
    start = filled;
  }

  // --- 2. le trade ----------------------------------------------------------
  const risk = riskUnit(sig);
  const reward = Math.abs(sig.takeProfit - sig.entry);
  const expiry = exec.legacyHorizonHours ? issuedAt + exec.legacyHorizonHours * 3_600_000 : Infinity;
  let bestR = 0; // meilleure excursion favorable, en R
  let worstR = 0; // pire excursion defavorable, en R

  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    if (b.openTime >= expiry) {
      const last = bars[i - 1]?.close ?? sig.entry;
      return { phase: "closed", outcome: "expired", exitPrice: last, r: up(last - sig.entry) / risk, closedAt: expiry };
    }
    const hitStop = long ? b.low <= sig.stopLoss : b.high >= sig.stopLoss;
    const hitTarget = !(exec.orderType === "limit" && i === start) && (long ? b.high >= sig.takeProfit : b.low <= sig.takeProfit);
    const closedAt = b.openTime + 60_000;
    if (hitStop) return { phase: "closed", outcome: "stop", exitPrice: sig.stopLoss, r: -1, closedAt };
    if (hitTarget) return { phase: "closed", outcome: "target", exitPrice: sig.takeProfit, r: plannedRR(sig), closedAt };

    // La premiere bougie d'un market contient des prix d'avant l'emission :
    // elle ne compte pas pour la peremption.
    if (exec.orderType === "limit" || i > start) {
      bestR = Math.max(bestR, up((long ? b.high : b.low) - sig.entry) / risk);
      worstR = Math.max(worstR, -up((long ? b.low : b.high) - sig.entry) / risk);
    }
  }
  if (exec.legacyHorizonHours && Date.now() >= expiry) {
    const last = bars.length ? bars[bars.length - 1].close : sig.entry;
    return { phase: "closed", outcome: "expired", exitPrice: last, r: up(last - sig.entry) / risk, closedAt: expiry };
  }

  const lastPrice = bars.length ? bars[bars.length - 1].close : sig.entry;
  const towardTarget = (bestR * risk) / reward;
  const towardStop = worstR; // en R, le chemin vers le stop est deja une fraction
  const staleReason =
    towardTarget >= exec.staleAtTargetPct / 100
      ? `the price already went ${exec.staleAtTargetPct}% of the way to the target`
      : towardStop >= exec.staleAtStopPct / 100
        ? `the price already went ${exec.staleAtStopPct}% of the way to the stop`
        : undefined;
  return { phase: "open", sellable: !staleReason, staleReason, lastPrice, unrealizedR: up(lastPrice - sig.entry) / risk };
}
