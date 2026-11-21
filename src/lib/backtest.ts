/**
 * Le backtest DECLARE par le builder.
 *
 * XSignals ne le verifie pas : ce sont ses chiffres, affiches comme tels
 * ("declared by the builder"). Ce qu'on garantit, c'est qu'il ne bouge plus :
 * il est dans le message que le builder signe avec son wallet, et dans la
 * carte de l'agent, dont l'empreinte est gravee on-chain. Le changer, c'est
 * re-epingler la carte -- visible.
 *
 * Et il est toujours montre a cote du bilan live, qui finit par le juger.
 */
export type Backtest = {
  /** Nombre de trades. */
  trades: number;
  /** Duree couverte, en jours. */
  periodDays: number;
  /** En pourcentage, 0 a 100. */
  winRatePct: number;
  sharpe?: number;
  /** Pire chute, en % du capital (nombre positif : 12 = -12 %). */
  maxDrawdownPct?: number;
  /** Rendement total sur la periode, en %. */
  returnPct?: number;
  /** Esperance par trade, en R. */
  avgR?: number;
  profitFactor?: number;
  feesIncluded: boolean;
  /** Comment il a ete obtenu, en une phrase : outil, donnees, hypotheses. */
  method?: string;
};

function num(v: unknown, what: string, min: number, max: number, integer = false): number {
  const n = typeof v === "string" ? Number(v) : (v as number);
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new Error(`backtest.${what}: ${integer ? "a whole number" : "a number"} from ${min} to ${max}`);
  }
  return Math.round(n * 100) / 100;
}
const opt = (v: unknown, what: string, min: number, max: number) =>
  v === undefined || v === null || v === "" ? undefined : num(v, what, min, max);

/** Valide un backtest saisi. Absent -> null. Leve une Error au message lisible. */
export function parseBacktest(input: unknown): Backtest | null {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "object") throw new Error("backtest: an object");
  const b = input as Record<string, unknown>;
  const method = b.method === undefined ? undefined : String(b.method).trim();
  if (method !== undefined && (method.length > 200 || /[\r\n]/.test(method))) throw new Error("backtest.method: one line, at most 200 characters");
  const out: Backtest = {
    trades: num(b.trades, "trades", 1, 1_000_000, true),
    periodDays: num(b.periodDays, "periodDays", 1, 36_500, true),
    winRatePct: num(b.winRatePct, "winRatePct", 0, 100),
    sharpe: opt(b.sharpe, "sharpe", -20, 20),
    maxDrawdownPct: opt(b.maxDrawdownPct, "maxDrawdownPct", 0, 100),
    returnPct: opt(b.returnPct, "returnPct", -100, 1_000_000),
    avgR: opt(b.avgR, "avgR", -10, 50),
    profitFactor: opt(b.profitFactor, "profitFactor", 0, 1000),
    feesIncluded: b.feesIncluded === true || b.feesIncluded === "true",
    ...(method ? { method } : {}),
  };
  // Des cles absentes plutot que "undefined" : la carte est hachee octet par octet.
  for (const k of Object.keys(out) as (keyof Backtest)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** En une ligne, pour le message signe et pour la carte du marche. */
export function describeBacktest(b: Backtest): string {
  const parts = [
    `${b.trades} trades over ${b.periodDays} days`,
    `win rate ${b.winRatePct}%`,
    b.avgR !== undefined ? `avg ${b.avgR >= 0 ? "+" : ""}${b.avgR}R` : null,
    b.sharpe !== undefined ? `Sharpe ${b.sharpe}` : null,
    b.returnPct !== undefined ? `return ${b.returnPct >= 0 ? "+" : ""}${b.returnPct}%` : null,
    b.maxDrawdownPct !== undefined ? `max drawdown -${b.maxDrawdownPct}%` : null,
    b.profitFactor !== undefined ? `profit factor ${b.profitFactor}` : null,
    b.feesIncluded ? "fees included" : "fees not included",
  ];
  return parts.filter(Boolean).join(", ");
}
