/** Settle the calls past their horizon, then print the scoreboard. */
import { resolveDue, scoreboard } from "../src/lib/score";

const fresh = await resolveDue();
console.log(`\n  ${fresh.length} signal(aux) arrive(s) a echeance\n`);

for (const row of scoreboard()) {
  const rate = row.rate === null ? " n/a " : `${(row.rate * 100).toFixed(0)}%`;
  const totalR = row.resolved ? `${row.totalR >= 0 ? "+" : ""}${row.totalR.toFixed(1)}R` : "  -  ";
  const avgR = row.avgR != null ? `${row.avgR >= 0 ? "+" : ""}${row.avgR.toFixed(2)}R` : "  -  ";
  console.log(
    `  ${row.ownerAccount.slice(0, 22).padEnd(24)} win ${rate.padStart(4)}   total ${totalR.padStart(7)}   avg ${avgR.padStart(6)}   ${row.resolved} settled   agents: ${row.agents.join(", ")}`,
  );
}
console.log(`\n  1R = what the trade risks, from entry to stop. A winner pays its planned
  reward-to-risk, a loser costs exactly 1R. Win rate alone hides a lot: the
  average per call is the number that survives a bad tenth trade.
  Record held against the OPERATOR, not the agent. Settled once a day.\n`);
