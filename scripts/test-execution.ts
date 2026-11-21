/**
 * Les regles d'execution, sur des bougies fabriquees : pas de reseau.
 *   npx tsx scripts/test-execution.ts
 */
import { checkAtIssue, parseExecution, tradeState, type Execution } from "../src/lib/execution";
import type { Candle } from "../src/lib/price";
import type { Signal } from "../src/lib/signal";

let pass = 0, fail = 0;
const ok = (c: boolean, label: string, extra = "") => {
  c ? pass++ : fail++;
  console.log(`  ${c ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
};

const T0 = Date.UTC(2026, 10, 20, 12, 0);
// LONG 1500, stop 1490 (1R = 10), objectif 1530 (+3R).
const sig = (o: Partial<Signal> = {}): Signal => ({
  agentId: "t", asset: "ETH", direction: "LONG", entry: 1500, stopLoss: 1490, takeProfit: 1530,
  confidence: 0.6, issuedAt: new Date(T0).toISOString(), nonce: "00", ...o,
});
const market: Execution = { orderType: "market", staleAtTargetPct: 30, staleAtStopPct: 50 };
const limit: Execution = { ...market, orderType: "limit" };
/** Une bougie par minute : [low, high, close]. */
const bars = (...rows: [number, number, number][]): Candle[] =>
  rows.map(([low, high, close], i) => ({ openTime: T0 + i * 60_000, low, high, close }));
const state = (s: Signal, e: Execution, b: Candle[], ref?: number) => tradeState(s, e, b, T0, ref);
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

console.log("\n  reglages du builder");
ok(parseExecution({ orderType: "limit", staleAtTargetPct: 20, staleAtStopPct: 40 }).staleAtStopPct === 40, "limit, 20 % vers le TP, 40 % vers le SL -> accepte (X et Y differents)");
ok(throws(() => parseExecution({ staleAtTargetPct: 60 })), "60 % -> refuse (max 50)");
ok(throws(() => parseExecution({ staleAtStopPct: 2 })), "2 % -> refuse (min 5)");
ok(throws(() => parseExecution({ orderType: "stop" })), "type d'ordre inconnu -> refuse");

console.log("\n  a l'emission (prix de reference 1500)");
ok(checkAtIssue(sig(), market, 1500) === null, "market a 1500 -> accepte");
ok(checkAtIssue(sig(), market, 1505) === null, "marche a 1505 (0,33 %) -> accepte");
ok(checkAtIssue(sig({ entry: 1400, stopLoss: 1390, takeProfit: 1450 }), market, 1500) !== null, "la faille : LONG entree 1400 quand l'ETH vaut 1500 -> refuse");
ok(checkAtIssue(sig({ stopLoss: 1510 }), market, 1500) !== null, "stop au-dessus de l'entree d'un LONG -> refuse");
ok(checkAtIssue(sig({ stopLoss: 1300 }), market, 1500) !== null, "stop a 13 % -> refuse (max 10 %) : un perdant ne peut pas courir indefiniment");
ok(checkAtIssue(sig({ takeProfit: 1700 }), market, 1500) !== null, "objectif a 13 % -> refuse");
ok(checkAtIssue(sig({ entry: 1480, stopLoss: 1470, takeProfit: 1510 }), limit, 1500) === null, "limit LONG sous le marche -> accepte");
ok(checkAtIssue(sig({ entry: 1530, stopLoss: 1520, takeProfit: 1560 }), limit, 1500) !== null, "limit LONG au-dessus du marche -> refuse");

console.log("\n  la vente (X = 30 % vers le TP = 1509, Y = 50 % vers le SL = 1495)");
const sellable = (s: ReturnType<typeof state>) => s.phase === "pending" || (s.phase === "open" && s.sellable);
ok(sellable(state(sig(), market, bars([1499, 1502, 1501], [1499, 1505, 1504]))), "1505 au plus haut -> vendu");
ok(!sellable(state(sig(), market, bars([1499, 1502, 1501], [1500, 1510, 1508]))), "1510 touche : 33 % vers le TP -> plus vendu");
ok(!sellable(state(sig(), market, bars([1499, 1502, 1501], [1500, 1510, 1508], [1499, 1501, 1500]))), "revenu a 1500 ensuite -> toujours plus vendu (la peremption est definitive)");
ok(!sellable(state(sig(), market, bars([1499, 1502, 1501], [1494, 1500, 1496]))), "1494 touche : 60 % vers le SL -> plus vendu");
ok(sellable(state(sig(), market, bars([1494, 1512, 1500]))), "la 1re bougie (prix d'avant l'emission) ne perime pas");
const s1 = state(sig(), market, bars([1499, 1502, 1501], [1500, 1506, 1505]));
ok(s1.phase === "open" && Math.abs(s1.unrealizedR - 0.5) < 1e-9, "ouvert a 1505 -> +0,5R latent", s1.phase === "open" ? `${s1.unrealizedR}R` : s1.phase);

console.log("\n  la cloture (pas de minuterie)");
const tgt = state(sig(), market, bars([1499, 1502, 1501], [1500, 1531, 1530]));
ok(tgt.phase === "closed" && tgt.outcome === "target" && tgt.r === 3, "objectif touche -> clos, +3R");
const stp = state(sig(), market, bars([1499, 1502, 1501], [1489, 1500, 1490]));
ok(stp.phase === "closed" && stp.outcome === "stop" && stp.r === -1, "stop touche -> clos, -1R");
const both = state(sig(), market, bars([1499, 1502, 1501], [1489, 1531, 1500]));
ok(both.phase === "closed" && both.outcome === "stop", "stop et objectif dans la meme bougie -> le stop (le doute ne profite pas au builder)");
const many = Array.from({ length: 3000 }, (): [number, number, number] => [1497, 1503, 1500]);
ok(state(sig(), market, bars(...many)).phase === "open", "deux jours sans toucher ni l'un ni l'autre -> toujours ouvert");
const legacy = state(sig(), { ...market, legacyHorizonHours: 1 }, bars(...many));
ok(legacy.phase === "closed" && legacy.outcome === "expired", "ancien engagement a echeance -> clos au marche a son echeance");

console.log("\n  les ordres limit (LONG 1480, stop 1470, TP 1510, marche 1500 a l'emission)");
const lim = sig({ entry: 1480, stopLoss: 1470, takeProfit: 1510 });
ok(state(lim, limit, bars([1495, 1502, 1500]), 1500).phase === "pending", "pas encore atteint -> en attente, vendu");
ok(state(lim, limit, bars([1495, 1502, 1500], [1479, 1490, 1485]), 1500).phase === "open", "atteint a la 2e bougie -> ouvert");
ok(state(lim, limit, bars([1479, 1511, 1500]), 1500).phase === "open", "rempli et TP dans la meme bougie -> le TP ne compte pas");
ok(state(lim, limit, bars([1495, 1504, 1503]), 1500).phase === "cancelled", "parti a 1504 (30 % vers le TP depuis 1500) sans le remplir -> annule, hors bilan");

console.log(`\n  ${pass}/${pass + fail} attendus\n`);
process.exitCode = fail ? 1 : 0;
