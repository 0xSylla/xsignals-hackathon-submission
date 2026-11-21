/** Close the trades whose stop or target was hit, then print the scoreboard. */
import { findAgents } from "../src/lib/registry";
import { scoreboard } from "../src/lib/score";
import { snapshot } from "../src/lib/store";
import { refreshTrades } from "../src/lib/trades";

const { resolved, open } = await refreshTrades();
console.log(`\n  ${resolved.length} trade(s) clos a l'instant, ${open.length} encore ouvert(s)\n`);

for (const row of scoreboard(await snapshot(), await findAgents(""), open)) {
  const rate = row.rate === null ? " n/a " : `${(row.rate * 100).toFixed(0)}%`;
  const totalR = row.resolved ? `${row.totalR >= 0 ? "+" : ""}${row.totalR.toFixed(1)}R` : "  -  ";
  const avgR = row.avgR != null ? `${row.avgR >= 0 ? "+" : ""}${row.avgR.toFixed(2)}R` : "  -  ";
  console.log(
    `  ${row.ownerAccount.slice(0, 22).padEnd(24)} win ${rate.padStart(4)}   total ${totalR.padStart(7)}   avg ${avgR.padStart(6)}   ${row.resolved} closed, ${row.open} open (${row.unrealizedR.toFixed(1)}R)   agents: ${row.agents.join(", ")}`,
  );
}
console.log(`\n  1R = what the trade risks, from entry to stop. A winner pays its planned
  reward-to-risk, a loser costs exactly 1R. Win rate alone hides a lot: the
  average per call is the number that survives a bad tenth trade.
  Record held against the OPERATOR, not the agent. A trade counts when its stop or target is hit.\n`);
