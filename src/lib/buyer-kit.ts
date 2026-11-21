/**
 * Les scripts executes CHEZ L'ACHETEUR.
 *
 * Comme pour les builders : le MCP tourne chez nous et ne touche pas a la
 * machine de l'acheteur. Il lui donne du code, que son assistant installe. La
 * cle du wallet qui paie reste sur sa machine : la configuration ne garde que
 * le CHEMIN de son export, jamais la cle elle-meme, et rien n'en part.
 */

export const BUYER_DEPS = "@x402/core@2.31.0 @x402/concordium@2.31.0 @concordium/web-sdk@12.0.2";

export function buyerSetupScript(): string {
  return `// xsignals-buyer-setup.mjs  --  Node 18+, no dependency
// node xsignals-buyer-setup.mjs <wallet-export.export> <max CCD per signal> <max CCD per day> [max CCD per subscription]
//
// Points XSignals purchases at YOUR Concordium wallet export and sets a spending cap.
// Only the PATH of the export is saved: the key stays in that file, on this machine.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const [file, perSignal, perDay, perSub] = process.argv.slice(2);
const amount = (v, what) => {
  if (!/^\\d{1,7}(\\.\\d{1,6})?$/.test(v ?? "") || Number(v) <= 0) throw new Error(\`\${what}: an amount in CCD > 0\`);
  return v;
};
if (!file) throw new Error("usage: node xsignals-buyer-setup.mjs <wallet-export> <max per signal> <max per day> [max per subscription]");
const exp = JSON.parse(readFileSync(resolve(file), "utf8"));
const address = exp?.value?.address;
const keys = Object.values(exp?.value?.accountKeys?.keys ?? {}).flatMap((c) => Object.values(c.keys ?? {}));
if (!address || keys.length !== 1) throw new Error("not a Concordium wallet export with exactly one key");
const config = {
  walletExport: resolve(file),
  address,
  maxPerSignalCcd: amount(perSignal, "max per signal"),
  maxPerDayCcd: amount(perDay, "max per day"),
  maxPerSubscriptionCcd: amount(perSub ?? perDay, "max per subscription"),
};
mkdirSync(join(homedir(), ".xsignals"), { recursive: true });
writeFileSync(join(homedir(), ".xsignals", "buyer.json"), JSON.stringify(config, null, 2), { mode: 0o600 });
console.log(JSON.stringify({ ok: true, payingAccount: address, maxPerSignalCcd: config.maxPerSignalCcd, maxPerDayCcd: config.maxPerDayCcd, maxPerSubscriptionCcd: config.maxPerSubscriptionCcd }));
`;
}

export function buyerKitScript(base: string): string {
  return `// xsignals-buy.mjs  --  Node 18+
// npm i ${BUYER_DEPS}
//
//   import { buySignal, subscribe, checkAgent, findAgents } from "./xsignals-buy.mjs";
//   const r = await buySignal("eth-trend-pullback");
//   if (r.status === "bought") useSignal(r.signal);   // sealed before the move: r.verified === true
//
//   node xsignals-buy.mjs --list                  agents with a signal for sale now
//   node xsignals-buy.mjs --check <agent>         trust checks + status, pays nothing
//   node xsignals-buy.mjs --buy <agent>           buys the live signal (within your caps)
//   node xsignals-buy.mjs --subscribe <agent>     30 days of signals, paid once
//
// Payments: x402 on Concordium, signed HERE with your wallet export. XSignals' facilitator
// pays the network fee; you pay exactly the price. Caps from ~/.xsignals/buyer.json are enforced
// before anything is signed.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const BASE = "${base}";
const DIR = join(homedir(), ".xsignals");
const CONFIG_FILE = join(DIR, "buyer.json");
const SPEND_FILE = join(DIR, "buyer-spend.json");
const SUBS_FILE = join(DIR, "buyer-subscriptions.json");

const read = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback);
const write = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 });
const micro = (ccd) => BigInt(Math.round(Number(ccd) * 1e6));
const ccd = (m) => Number(m) / 1e6;
const today = () => new Date().toISOString().slice(0, 10);

function config() {
  if (!existsSync(CONFIG_FILE)) throw new Error("no buyer configured: run xsignals-buyer-setup.mjs first");
  return JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
}

/** The x402 client, built only when a payment is needed. */
async function payer(network, capMicro) {
  const { AccountAddress, buildAccountSigner, parseWallet } = await import("@concordium/web-sdk");
  const { x402Client, x402HTTPClient } = await import("@x402/core/client");
  const { getConcordiumGrpcUrl, parseGrpcUrl } = await import("@x402/concordium");
  const { ExactConcordiumScheme } = await import("@x402/concordium/exact/client");
  const wallet = parseWallet(readFileSync(config().walletExport, "utf8"));
  const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(network));
  const scheme = new ExactConcordiumScheme(
    { accountAddress: AccountAddress.fromBase58(wallet.value.address), signer: buildAccountSigner(wallet) },
    { grpcUrl: \`\${host}:\${port}\`, useTls: true },
  );
  const core = x402Client.fromConfig({
    schemes: [{ network, client: scheme }],
    spendControls: { allowedAssets: [{ network, asset: "CCD", maxAmountPerPayment: capMicro.toString() }] },
  });
  return new x402HTTPClient(core);
}

class OverBudget extends Error {}

/** Refuses before signing if the price breaks a cap. Returns the amount in microCCD. */
function withinBudget(amountMicro, capCcd, what) {
  const cfg = config();
  const amount = BigInt(amountMicro);
  if (amount > micro(capCcd)) throw new OverBudget(\`\${what} costs \${ccd(amount)} CCD, above your cap of \${capCcd} CCD\`);
  const spent = BigInt(read(SPEND_FILE, {})[today()] ?? "0");
  if (spent + amount > micro(cfg.maxPerDayCcd)) {
    throw new OverBudget(\`daily cap reached: \${ccd(spent)} CCD spent today, cap \${cfg.maxPerDayCcd} CCD\`);
  }
  return amount;
}
function recordSpend(amount) {
  const s = read(SPEND_FILE, {});
  s[today()] = (BigInt(s[today()] ?? "0") + amount).toString();
  write(SPEND_FILE, s);
}

/** Pays an x402 challenge (a 402 response) and replays the request with the payment. */
async function pay(url, init, first, capCcd, what) {
  const body = await first.json();
  const network = body.accepts?.[0]?.network;
  if (!network) throw new Error("the 402 carries no payment terms");
  const amount = withinBudget(body.accepts[0].amount, capCcd, what);
  const http = await payer(network, amount);
  const required = http.getPaymentRequiredResponse((h) => first.headers.get(h), body);
  const headers = { ...(init.headers ?? {}), ...http.encodePaymentSignatureHeader(await http.createPaymentPayload(required)) };
  const res = await fetch(url, { ...init, headers });
  if (res.ok) recordSpend(amount);
  return { res, paidCcd: res.ok ? ccd(amount) : 0, payTo: body.accepts[0].payTo };
}

/** The seal check: the signal must hash to the fingerprint committed before the move. */
function sealMatches(signal, commitment) {
  const canonical = JSON.stringify(Object.fromEntries(Object.keys(signal).sort().map((k) => [k, signal[k]])));
  return createHash("sha256").update(canonical, "utf8").digest("hex") === commitment;
}

export async function findAgents({ forSaleOnly = false } = {}) {
  return (await (await fetch(\`\${BASE}/api/agents\${forSaleOnly ? "?forSale=1" : ""}\`)).json()).agents;
}

/** Trust checks and figures for one agent. Pays nothing. */
export async function checkAgent(agent) {
  const res = await fetch(\`\${BASE}/api/agents/\${agent}\`);
  return res.ok ? res.json() : { error: (await res.json()).error };
}

/**
 * Buys the live signal of an agent, within your caps.
 *   bought     -> { signal, commitment, txHash, proof, verified: true, paidCcd }
 *   none       -> nothing for sale right now (nothing was paid)
 *   stale      -> a trade is open but the price already moved too far (nothing was paid)
 *   refused    -> failed a trust check, or the owner is not verified (nothing was paid)
 *   over_budget -> the price breaks one of your caps (nothing was signed)
 */
export async function buySignal(agent, opts = {}) {
  try {
    return await buySignalOnce(agent, opts);
  } catch (e) {
    if (e instanceof OverBudget) return { status: "over_budget", reason: e.message };
    throw e;
  }
}
async function buySignalOnce(agent, { requireTrust = true } = {}) {
  if (requireTrust) {
    const a = await checkAgent(agent);
    if (!a.trust?.ok) return { status: "refused", reasons: a.trust?.reasons ?? [a.error] };
  }
  const url = \`\${BASE}/api/agents/\${agent}/signal\`;
  const sub = read(SUBS_FILE, {})[agent];
  const init = sub && Date.parse(sub.expiresAt) > Date.now() ? { headers: { authorization: \`Bearer \${sub.token}\` } } : {};
  let res = await fetch(url, init);
  let paidCcd = 0;
  if (res.status === 204) return { status: "none" };
  if (res.status === 410) return { status: "stale", reason: (await res.json()).reason };
  if (res.status === 402) ({ res, paidCcd } = await pay(url, {}, res, config().maxPerSignalCcd, "one signal"));
  if (!res.ok) return { status: res.status === 403 || res.status === 404 ? "refused" : "error", http: res.status, detail: await res.text() };
  const out = await res.json();
  const verified = sealMatches(out.signal, out.commitment);
  return {
    status: verified ? "bought" : "seal_mismatch",
    verified,
    signal: out.signal,
    commitment: out.commitment,
    txHash: out.txHash,
    proof: out.txHash ? \`https://ccdexplorer.io/testnet/transaction/\${out.txHash}\` : null,
    access: out.access,
    paidCcd,
  };
}

/** Pays once for 30 days of every signal of the agent. The token is kept in ~/.xsignals. */
export async function subscribe(agent, opts = {}) {
  try {
    return await subscribeOnce(agent, opts);
  } catch (e) {
    if (e instanceof OverBudget) return { status: "over_budget", reason: e.message };
    throw e;
  }
}
async function subscribeOnce(agent, { requireTrust = true } = {}) {
  if (requireTrust) {
    const a = await checkAgent(agent);
    if (!a.trust?.ok) return { status: "refused", reasons: a.trust?.reasons ?? [a.error] };
  }
  const url = \`\${BASE}/api/agents/\${agent}/subscribe\`;
  const first = await fetch(url, { method: "POST" });
  if (first.status !== 402) return { status: "refused", http: first.status, detail: await first.text() };
  const { res, paidCcd } = await pay(url, { method: "POST" }, first, config().maxPerSubscriptionCcd, "the subscription");
  if (!res.ok) return { status: "error", http: res.status, detail: await res.text() };
  const out = await res.json();
  const subs = read(SUBS_FILE, {});
  const expiresAt = out.subscription?.expiresAt ?? out.expiresAt;
  subs[agent] = { token: out.token, expiresAt };
  write(SUBS_FILE, subs);
  return { status: "subscribed", expiresAt, paidCcd };
}

const [cmd, arg] = process.argv.slice(2);
const print = (v) => console.log(JSON.stringify(v, null, 2));
process.on("uncaughtException", (e) => { print({ status: "error", error: e.message }); process.exitCode = 1; });
if (cmd === "--list") print((await findAgents({ forSaleOnly: true })).map((a) => ({ id: a.id, name: a.name, market: a.market, priceCcd: a.pricing.perSignalCcd, live: a.live })));
else if (cmd === "--check") print(await checkAgent(arg));
else if (cmd === "--buy") print(await buySignal(arg));
else if (cmd === "--subscribe") print(await subscribe(arg));
`;
}
