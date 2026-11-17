/** The seller issues a call and commits its sealed fingerprint. */
import { loadOrCreateAgentKey, publicKeyId, signCommit } from "../src/lib/agent-key";
import { explorerUrl } from "../src/lib/commit";
import { MODE } from "../src/lib/mode";
import { newNonce, plannedRR, riskUnit, seal, type Signal } from "../src/lib/signal";
import { mutate } from "../src/lib/store";
import { decide } from "../src/lib/strategy";

const agentId = process.env.AGENT_TOKEN_ID || "oracle-1";

const call = await decide();
const signal: Signal = {
  agentId,
  asset: "ETH",
  direction: call.direction,
  entry: call.entry,
  stopLoss: call.stopLoss,
  takeProfit: call.takeProfit,
  confidence: Number(call.confidence.toFixed(2)),
  horizonHours: call.horizonHours,
  issuedAt: new Date().toISOString(),
  nonce: newNonce(),
};

const commitment = seal(signal);

/**
 * Le bot n'envoie pas de transaction et ne detient aucun CCD. Il signe
 * l'empreinte avec sa propre cle -- qui ne controle aucun fonds -- et
 * XSignals grave et paie.
 */
const key = loadOrCreateAgentKey(agentId);
const signature = signCommit(key.privateKey, agentId, commitment, signal.issuedAt);

const COMMIT_URL = process.env.COMMIT_URL ?? "http://localhost:3000/api/commit";
let txHash: string | null = null;
try {
  const res = await fetch(COMMIT_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ agentId, commitment, issuedAt: signal.issuedAt, signature }),
  });
  const data = (await res.json()) as { txHash?: string | null; error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  txHash = data.txHash ?? null;
} catch (err) {
  console.log(`
  sealing service unreachable: ${err instanceof Error ? err.message : err}`);
  console.log(`  the signal stays local and unsealed.
`);
  process.exit(1);
}

mutate((db) => {
  db.commitments.push({
    commitment,
    agentId,
    issuedAt: signal.issuedAt,
    horizonHours: signal.horizonHours,
    txHash,
  });
  db.sealed.push({ commitment, signal });
});

console.log(`\n  enveloppe deposee  [${MODE}]`);
console.log(`  agent .......... ${agentId}`);
console.log(`  fingerprint .... ${commitment}`);
console.log(`  issued at ...... ${signal.issuedAt}`);
console.log(`  content ........ ETH ${signal.direction} (confidence ${signal.confidence})`);
console.log(`  entry .......... ${signal.entry}`);
console.log(`  stop loss ...... ${signal.stopLoss}   (1R = ${riskUnit(signal).toFixed(2)})`);
console.log(`  take profit .... ${signal.takeProfit}   (${plannedRR(signal).toFixed(1)}R planned)`);
console.log(`  expires in ..... ${signal.horizonHours}h`);
console.log(`  signed by ...... ${publicKeyId(key.publicKey).slice(0, 28)}...`);
console.log(txHash ? `  on-chain ....... ${explorerUrl(txHash)}` : `  on-chain ....... (mock mode, not committed)`);
console.log(`\n  Le contenu reste secret jusqu'au paiement. Seule l'empreinte est publique.\n`);
