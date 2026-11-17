/** Verifie la signature d'engagement : authentique, et infalsifiable. */
import {
  loadOrCreateAgentKey, publicKeyId, signCommit, verifyCommit,
} from "../src/lib/agent-key";

const k = loadOrCreateAgentKey("omaha");
const pub = publicKeyId(k.publicKey);
const commitment = "a".repeat(64);
const issuedAt = new Date().toISOString();
const sig = signCommit(k.privateKey, "omaha", commitment, issuedAt);

const cases: [string, boolean][] = [
  ["signature authentique", verifyCommit(pub, "omaha", commitment, issuedAt, sig)],
  ["empreinte modifiee", !verifyCommit(pub, "omaha", "b".repeat(64), issuedAt, sig)],
  ["agent usurpe", !verifyCommit(pub, "fastalpha", commitment, issuedAt, sig)],
  ["date antidatee", !verifyCommit(pub, "omaha", commitment, "2020-01-01T00:00:00.000Z", sig)],
  ["autre cle publique", !verifyCommit(publicKeyId(loadOrCreateAgentKey("autre").publicKey) === pub ? "ed25519:" + "A".repeat(43) + "=" : "ed25519:" + "A".repeat(43) + "=", "omaha", commitment, issuedAt, sig)],
  ["signature tronquee", !verifyCommit(pub, "omaha", commitment, issuedAt, sig.slice(0, 20))],
];

let ko = 0;
for (const [label, ok] of cases) {
  if (!ok) ko++;
  console.log(`  ${ok ? "ok  " : "ECHEC"} ${label}`);
}
console.log(`\n  cle publique de l'agent : ${pub}`);
console.log(ko ? `  ${ko} echec(s)\n` : `  les ${cases.length} cas passent\n`);
process.exit(ko ? 1 : 0);
