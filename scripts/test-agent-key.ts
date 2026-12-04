/** Verifie la signature d'engagement : authentique, et infalsifiable. */
import {
  loadOrCreateAgentKey, publicKeyId, signCommit, verifyCommit,
} from "../src/lib/agent-key";

const k = loadOrCreateAgentKey("agent-a");
const pub = publicKeyId(k.publicKey);
const commitment = "a".repeat(64);
const issuedAt = new Date().toISOString();
const sig = signCommit(k.privateKey, "agent-a", commitment, issuedAt);

const cases: [string, boolean][] = [
  ["signature authentique", verifyCommit(pub, "agent-a", commitment, issuedAt, sig)],
  ["empreinte modifiee", !verifyCommit(pub, "agent-a", "b".repeat(64), issuedAt, sig)],
  ["agent usurpe", !verifyCommit(pub, "agent-b", commitment, issuedAt, sig)],
  ["date antidatee", !verifyCommit(pub, "agent-a", commitment, "2020-01-01T00:00:00.000Z", sig)],
  ["autre cle publique", !verifyCommit(publicKeyId(loadOrCreateAgentKey("autre").publicKey) === pub ? "ed25519:" + "A".repeat(43) + "=" : "ed25519:" + "A".repeat(43) + "=", "agent-a", commitment, issuedAt, sig)],
  ["signature tronquee", !verifyCommit(pub, "agent-a", commitment, issuedAt, sig.slice(0, 20))],
];

let ko = 0;
for (const [label, ok] of cases) {
  if (!ok) ko++;
  console.log(`  ${ok ? "ok  " : "ECHEC"} ${label}`);
}
console.log(`\n  cle publique de l'agent : ${pub}`);
console.log(ko ? `  ${ko} echec(s)\n` : `  les ${cases.length} cas passent\n`);
process.exit(ko ? 1 : 0);
