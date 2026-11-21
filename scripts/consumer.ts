/**
 * Wallet-Bot: the buyer. This is the demo's centrepiece.
 *
 * It does four things no human could do in a few seconds:
 *   1. check every seller's papers in the registry
 *   2. REFUSE the ones with no verified human behind them
 *   3. pay per call, with no account and no subscription
 *   4. check the seal: was this call committed BEFORE the market moved?
 */
import { hasVerifiedBadge } from "../src/lib/badge";
import { checkConcordiumBadge } from "../src/lib/concordium-mcp";
import { MODE } from "../src/lib/mode";
import { fetchAgentCard, findAgents, verifyCardHash } from "../src/lib/registry";
import { verifySeal, type Signal } from "../src/lib/signal";
import { addRefusal } from "../src/lib/store";
import { microToCcd } from "../src/lib/x402";
import { buyerClient } from "../src/lib/x402-buyer";

const E = String.fromCharCode(27);
const dim = (s: string) => `${E}[2m${s}${E}[0m`;
const green = (s: string) => `${E}[32m${s}${E}[0m`;
const red = (s: string) => `${E}[31m${s}${E}[0m`;
const bold = (s: string) => `${E}[1m${s}${E}[0m`;
const pad = (s: string) => `  ${s.padEnd(24, ".")}`;

const SKILL = "eth-direction-4h";

console.log(`\n${bold("  XSignals")} ${dim(`— Wallet-Bot  [${MODE}]`)}`);
console.log(dim(`  looking for: ${SKILL}\n`));

const entries = await findAgents(SKILL);
console.log(`  ${entries.length} agent(s) listed in the registry\n`);

type Candidate = { name: string; endpoint: string; tokenId: string };
const retained: Candidate[] = [];

for (const [i, entry] of entries.entries()) {
  const { card, rawHash } = await fetchAgentCard(entry.agentUri);
  console.log(`  ${bold(`[${i + 1}] ${card.name}`)}`);

  const cardOk = verifyCardHash(rawHash, entry.metadataHash);
  console.log(`${pad(" card")} ${cardOk ? green("authentic") : red("ALTERED AFTER REGISTRATION")}`);

  // Only contact the identity provider if the card is authentic: an altered
  // card already disqualifies the agent, and printing "not verified" would
  // suggest we checked its identity when we did not.
  const badged = cardOk ? await hasVerifiedBadge(entry.ownerAccount) : null;
  const badgeLabel =
    badged === null ? dim("not checked") : badged ? green("YES") : red("NO");
  console.log(`${pad(" verified human")} ${badgeLabel}`);

  // Le badge officiel : agent enregistre dans CIS-8004, carte bien formee,
  // empreinte conforme a la chaine. Seulement pour un agent qui existe on-chain.
  let official: boolean | null = null;
  if (cardOk && badged && entry.onChain) {
    const verdict = await checkConcordiumBadge(entry.onChain.tokenAddress);
    const tests = Object.values(verdict.checks).filter((v) => typeof v === "boolean");
    official = verdict.badge_valid;
    console.log(
      `${pad(" Concordium badge")} ${official ? green("VALID") : red("INVALID")} ${dim(`${tests.filter(Boolean).length}/${tests.length} checks · agent #${entry.onChain.tokenId}`)}`,
    );
  }

  if (!cardOk || !badged || official === false) {
    const reason = !cardOk
      ? "agent card altered after registration"
      : !badged
        ? "no verified human behind this agent"
        : "Concordium badge invalid";
    console.log(`  ${red(bold("-> REFUSED"))} ${dim(`(${reason})`)}\n`);
    await addRefusal({ at: new Date().toISOString(), agentId: entry.tokenId, reason });
    continue;
  }

  console.log(`  ${green(bold("-> accepted"))}\n`);
  // Test local uniquement : la carte epinglee on-chain pointe vers la prod.
  const override = process.env.SIGNAL_ENDPOINT_OVERRIDE;
  if (override) console.log(red(`  !! endpoint overridden for local testing: ${override}`));
  retained.push({ name: card.name, endpoint: override || (card.services?.signal ?? ""), tokenId: entry.tokenId });
}

if (!retained.length) {
  console.log(red("  No trustworthy seller. Wallet-Bot buys nothing.\n"));
  process.exit(0);
}

// Un vendeur retenu peut tout de meme etre hors ligne. On passe au suivant
// plutot que de tomber : c'est ce que ferait un vrai agent acheteur.
let seller: Candidate | null = null;
let first: Response | null = null;

for (const candidate of retained) {
  try {
    first = await fetch(candidate.endpoint);
    seller = candidate;
    break;
  } catch {
    console.log(dim(`  ${candidate.name} unreachable at ${candidate.endpoint}, skipping`));
  }
}

if (!seller || !first) {
  console.log(red("  No trustworthy seller answered. Wallet-Bot buys nothing."));
  process.exit(0);
}

console.log(`${bold(`  buying from ${seller.name}`)}`);
console.log("");

if (first.status === 204) {
  console.log(dim(`  nothing live right now. Probing is free, Wallet-Bot comes back later.\n`));
  process.exit(0);
}
if (first.status !== 402) {
  console.log(red(`  expected 402 Payment Required, got ${first.status}\n`));
  process.exit(1);
}

// --- the 402, read the standard way: from the PAYMENT-REQUIRED header -------
const x402 = buyerClient();
const required = x402.getPaymentRequiredResponse((h) => first.headers.get(h), await first.json());
const terms = required.accepts[0];
console.log(
  `${pad(" 402 received")} ${microToCcd(terms.amount)} CCD ${dim(`-> ${terms.payTo.slice(0, 16)}...  x402 v${required.x402Version}`)}`,
);
const sponsor = String(terms.extra?.feePayer ?? "");
console.log(`${pad(" fees paid by")} ${dim(sponsor ? `${sponsor.slice(0, 16)}... (the seller's facilitator)` : "?")}`);

// --- payment: signed here, sponsored and broadcast by the facilitator ------
let payload;
try {
  payload = await x402.createPaymentPayload(required);
} catch (err) {
  console.log(red(`  payment refused on our side: ${err instanceof Error ? err.message : err}\n`));
  process.exit(1);
}
console.log(`${pad(" payment signed")} ${green("yes")} ${dim("(no fee, no broadcast from Wallet-Bot)")}`);

// --- second call: with the signed payment ----------------------------------
const second = await fetch(seller.endpoint, { headers: x402.encodePaymentSignatureHeader(payload) });
if (!second.ok) {
  console.log(red(`  rejected by the seller: ${second.status} ${JSON.stringify(await second.json())}\n`));
  process.exit(1);
}
const settled = x402.getPaymentSettleResponse((h) => second.headers.get(h));
console.log(`${pad(" settled")} ${green(settled.transaction)}`);

const { signal, commitment, txHash } = (await second.json()) as {
  signal: Signal;
  commitment: string;
  txHash: string | null;
};
console.log(
  `${pad(" signal received")} ${bold(`ETH ${signal.direction}`)} ${dim(`confidence ${signal.confidence}`)}`,
);

// --- the seal check: the moment that makes the fraud impossible ------------
const sealOk = verifySeal(signal, commitment);
console.log(
  `${pad(" seal check")} ${sealOk ? green("OK") : red("FAILED — delivered content differs from the seal")}`,
);

if (!sealOk) {
  console.log(red(`\n  This seller delivered something other than what they sealed. No action taken.\n`));
  process.exit(1);
}

console.log(dim(`\n  The fingerprint was already committed at ${signal.issuedAt},`));
console.log(dim(`  before the market moved. The seller cannot have invented`));
console.log(dim(`  this call after the fact.`));
if (txHash) console.log(dim(`  proof: https://ccdexplorer.io/testnet/transaction/${txHash}`));

console.log(
  `
${bold(`  decision: ${signal.direction} ETH`)} ${dim(`entry ${signal.entry} | stop ${signal.stopLoss} | target ${signal.takeProfit}`)}
`,
);
