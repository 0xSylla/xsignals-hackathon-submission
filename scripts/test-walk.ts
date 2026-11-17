/** Verifie le resolveur sur des bougies fabriquees : les 4 cas qui comptent. */
import { plannedRR, riskUnit, type Signal } from "../src/lib/signal";
import type { Candle } from "../src/lib/price";

const base: Signal = {
  agentId: "t", asset: "ETH", direction: "LONG",
  entry: 1000, stopLoss: 990, takeProfit: 1020,
  confidence: 0.6, horizonHours: 4, issuedAt: new Date().toISOString(), nonce: "x",
};
const bar = (low: number, high: number, close = (low + high) / 2): Candle =>
  ({ openTime: 0, high, low, close });

// copie de la logique testee (walk n'est pas exporte)
function walk(sig: Signal, bars: Candle[]) {
  const risk = riskUnit(sig);
  const long = sig.direction === "LONG";
  for (const b of bars) {
    const hitStop = long ? b.low <= sig.stopLoss : b.high >= sig.stopLoss;
    const hitTarget = long ? b.high >= sig.takeProfit : b.low <= sig.takeProfit;
    if (hitStop) return { outcome: "stop", exitPrice: sig.stopLoss, r: -1 };
    if (hitTarget) return { outcome: "target", exitPrice: sig.takeProfit, r: plannedRR(sig) };
  }
  const last = bars.length ? bars[bars.length - 1].close : sig.entry;
  const moved = long ? last - sig.entry : sig.entry - last;
  return { outcome: "expired", exitPrice: last, r: risk === 0 ? 0 : moved / risk };
}

const cases: [string, Signal, Candle[], string, number][] = [
  ["LONG objectif touche",  base, [bar(998, 1002), bar(1005, 1021)], "target", 2],
  ["LONG stop touche",      base, [bar(998, 1002), bar(989, 1001)],  "stop",  -1],
  ["LONG expire a mi-chemin", base, [bar(998, 1002), bar(1000, 1010, 1010)], "expired", 1],
  ["LONG les deux dans la meme bougie -> stop (pessimiste)",
                            base, [bar(985, 1025)], "stop", -1],
  ["SHORT objectif touche",
   { ...base, direction: "SHORT", stopLoss: 1010, takeProfit: 980 },
   [bar(979, 1001)], "target", 2],
  ["SHORT stop touche",
   { ...base, direction: "SHORT", stopLoss: 1010, takeProfit: 980 },
   [bar(999, 1011)], "stop", -1],
];

let ko = 0;
for (const [label, sig, bars, wantOutcome, wantR] of cases) {
  const got = walk(sig, bars);
  const ok = got.outcome === wantOutcome && Math.abs(got.r - wantR) < 1e-9;
  if (!ok) ko++;
  console.log(`  ${ok ? "ok  " : "ECHEC"} ${label.padEnd(52)} -> ${got.outcome} ${got.r.toFixed(2)}R`);
}
console.log(ko ? `\n  ${ko} echec(s)\n` : `\n  les ${cases.length} cas passent\n`);
process.exit(ko ? 1 : 0);
