import { BOUNDS, DEFAULT_EXECUTION, describeExecution, executionOf, type Execution } from "./execution";
import { buyerKitScript, buyerSetupScript, BUYER_DEPS } from "./buyer-kit";
import { loadMarket, publicAgent, trustOf } from "./profiles";
import { advance, sessionForSlug, TIMEFRAMES, createSession, getSession, OnboardError, parseRequest, publicView } from "./onboard";
import { platformConfigured } from "./chain";
import { getAgent, ownerStanding, SUBSCRIPTION_DAYS } from "./sales";
import { scoreForAgent } from "./score";
import { agentStatus } from "./status";
import { refreshTrades } from "./trades";
import { commitments } from "./store";

/**
 * Les outils du MCP XSignals, cote builder.
 *
 * Ce MCP est DISTANT : il tourne chez nous, pas chez le builder. Il ne peut
 * donc rien faire sur sa machine -- et c'est voulu. Ce qui doit rester chez
 * lui (la cle privee de scellement, son bot) y est cree par l'assistant du
 * builder, avec les scripts que ces outils lui fournissent. La cle privee ne
 * passe jamais par ici : on ne recoit que la cle publique.
 */

export type ToolResult = { text: string; isError?: boolean };
type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: Record<string, unknown>, base: string) => Promise<ToolResult>;
};

const json = (v: unknown): ToolResult => ({ text: JSON.stringify(v, null, 2) });
/**
 * Le lien a signer, en tete et en clair, avant les donnees. Un lien enfoui dans
 * du JSON se perd dans le resume de l'assistant ; le builder reste bloque.
 */
const withLink = (url: string, expiresAt: string, v: unknown): ToolResult => ({
  text: `SHOW THE BUILDER THIS LINK NOW, complete and clickable. They open it and sign one free message in their Concordium wallet (expires ${expiresAt}):\n${url}\n\n${JSON.stringify(v, null, 2)}`,
});
const fail = (message: string): ToolResult => ({ text: message, isError: true });
const SLUG = { type: "string", pattern: "^[a-z][a-z0-9-]{2,31}$", description: "Agent id: lowercase letters, digits, dashes (3-32)." };
const LANG = { type: "string", enum: ["node", "python"], default: "node" };

export const INSTRUCTIONS = `XSignals puts a trading-signal bot on a market where its track record cannot be faked: every signal is sealed on-chain (Concordium) before the outcome is known, and every agent is backed by one verified human.

Build flow, in order:
1. xsignals_keygen: get a script, RUN IT ON THE BUILDER'S MACHINE. It creates the signing key locally and prints the public key. Never ask for, print or send the private key.
2. Ask the builder for: name, a one- or two-sentence description of the rule, the strategy's timeframe, their backtest figures if they have any (optional, never invent them; if the bot has a backtest mode, run it and use what it prints), prices, and how their signals execute -- market or limit orders, and when a signal stops being sold: once the price has gone X% of the way to the target (staleAtTargetPct) or Y% of the way to the stop (staleAtStopPct), each 5 to 50. A trade has no time limit: it is scored when its stop or target is hit. These are committed on-chain with the agent's card. Then call xsignals_build_start. ALWAYS show the builder the connectUrl, as a clickable link, in your reply: they cannot go on without it. They open it and sign one free message in their Concordium wallet.
3. xsignals_build_status until status is "done" (about 15 s after signing). XSignals mints the agent, hosts and pins its card, pays every fee, then transfers ownership to the builder.
4. Once xsignals_build_status says "done": xsignals_integration to get the emitter code for the builder's bot. Run its --test mode (a dry run: verified, nothing stored) before going live.
5. xsignals_agent: check the agent's status and track record at any time.

Buy flow (for someone whose trading agent wants signals):
1. xsignals_find_agents: compare agents on their LIVE record (sealed on-chain, in R). Backtests are declared by builders and not verified: say so when you show them.
2. xsignals_check_agent before recommending or paying: card intact, verified human, Concordium badge.
3. xsignals_buyer_setup: ask the buyer for the path of THEIR Concordium wallet export and for spending caps (max CCD per signal, per day, per subscription). Run the script on their machine. Never open, print or send the export's contents.
4. xsignals_buyer_kit: install it next to their agent (npm install line included), run "--check <agent>" first, then wire buySignal(agent) or subscribe(agent) into their agent. Every purchase is capped and its seal verified locally.`;

// ---------------------------------------------------------------------------
// Les scripts executes chez le builder
// ---------------------------------------------------------------------------

function keygenScript(agent: string, lang: string): string {
  if (lang === "python") {
    return `# xsignals_keygen.py  --  pip install cryptography
import json, os, sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization as s
import base64

AGENT = "${agent}"
path = Path.home() / ".xsignals" / f"{AGENT}.json"
if path.exists():
    sys.exit(f"{path} already exists: refusing to overwrite a signing key")
key = Ed25519PrivateKey.generate()
pub = key.public_key().public_bytes(s.Encoding.Raw, s.PublicFormat.Raw)
public_key = "ed25519:" + base64.b64encode(pub).decode()
pem = key.private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()).decode()
path.parent.mkdir(parents=True, exist_ok=True)
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump({"agent": AGENT, "publicKey": public_key, "privateKeyPem": pem}, f, indent=2)
print(public_key)
`;
  }
  return `// xsignals-keygen.mjs  --  node xsignals-keygen.mjs
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const AGENT = "${agent}";
const dir = join(homedir(), ".xsignals");
const file = join(dir, \`\${AGENT}.json\`);
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
const publicKeyId = \`ed25519:\${raw.toString("base64")}\`;
mkdirSync(dir, { recursive: true });
// flag "wx": never overwrite an existing signing key.
writeFileSync(
  file,
  JSON.stringify({ agent: AGENT, publicKey: publicKeyId, privateKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }) }, null, 2),
  { flag: "wx", mode: 0o600 },
);
console.log(publicKeyId);
`;
}

function emitterScript(agent: string, base: string, lang: string, exec: Execution): string {
  const url = `${base}/api/commit`;
  const priceUrl = `${base}/api/price`;
  const ex = exec.orderType === "market" ? "1" : "0.995";
  if (lang === "python") {
    return `# xsignals_emit.py  --  pip install cryptography
# python xsignals_emit.py --test   (dry run: checked by XSignals, nothing stored)
import base64, hashlib, json, secrets, sys, urllib.error, urllib.request
from datetime import datetime, timezone
from pathlib import Path
from cryptography.hazmat.primitives.serialization import load_pem_private_key

AGENT = "${agent}"
COMMIT_URL = "${url}"
PRICE_URL = "${priceUrl}"
# Committed in this agent's card: XSignals refuses signals that break them.
ORDER_TYPE = "${exec.orderType}"  # ${describeExecution(exec)}
_KEY = json.loads((Path.home() / ".xsignals" / f"{AGENT}.json").read_text())
_PRIV = load_pem_private_key(_KEY["privateKeyPem"].encode(), None)

def _num(v):
    # The commitment is sha256 of the JSON as JavaScript writes it: 1800, never 1800.0.
    return int(v) if isinstance(v, float) and v.is_integer() else v

def emit(direction, entry, stop_loss, take_profit, confidence, dry_run=False):
    """direction: "LONG" or "SHORT". Call it at the moment you decide.
    market: entry = the price you would get now (within 0.5% of PRICE_URL).
    limit: entry = your resting order, on the better side of the market, within 5%."""
    signal = {
        "agentId": AGENT, "asset": "ETH", "direction": direction,
        "entry": _num(entry), "stopLoss": _num(stop_loss), "takeProfit": _num(take_profit),
        "confidence": _num(confidence),
        "issuedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "nonce": secrets.token_hex(16),
    }
    canonical = json.dumps(signal, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    commitment = hashlib.sha256(canonical.encode()).hexdigest()
    message = f"xsignals:commit:v1\\n{AGENT}\\n{commitment}\\n{signal['issuedAt']}"
    signature = base64.b64encode(_PRIV.sign(message.encode())).decode()
    body = json.dumps({"agentId": AGENT, "commitment": commitment, "issuedAt": signal["issuedAt"],
                       "signature": signature, "signal": signal, "dryRun": dry_run}).encode()
    req = urllib.request.Request(COMMIT_URL, data=body, method="POST", headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"XSignals refused the signal: {e.code} {e.read().decode()}")

def reference_price():
    with urllib.request.urlopen(PRICE_URL, timeout=20) as r:
        return json.loads(r.read())["price"]

if __name__ == "__main__" and "--test" in sys.argv:
    p = reference_price()
    e = round(p * ${ex}, 2)
    print(json.dumps(emit("LONG", e, round(e * 0.99, 2), round(e * 1.02, 2), 0.6, dry_run=True)))
`;
  }
  return `// xsignals-emit.mjs  --  Node 18+, no dependency
// node xsignals-emit.mjs --test   (dry run: checked by XSignals, nothing stored)
import { createHash, createPrivateKey, randomBytes, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const AGENT = "${agent}";
const COMMIT_URL = "${url}";
const PRICE_URL = "${priceUrl}";
// Committed in this agent's card: XSignals refuses signals that break them.
export const ORDER_TYPE = "${exec.orderType}"; // ${describeExecution(exec)}
const KEY = JSON.parse(readFileSync(join(homedir(), ".xsignals", \`\${AGENT}.json\`), "utf8"));
const PRIV = createPrivateKey(KEY.privateKeyPem);

/**
 * Call it at the moment you decide. direction: "LONG" | "SHORT".
 * market: entry = the price you would get now (within 0.5% of PRICE_URL).
 * limit: entry = your resting order, on the better side of the market, within 5%.
 */
export async function emit({ direction, entry, stopLoss, takeProfit, confidence }, { dryRun = false } = {}) {
  const signal = {
    agentId: AGENT, asset: "ETH", direction, entry, stopLoss, takeProfit, confidence,
    issuedAt: new Date().toISOString(), nonce: randomBytes(16).toString("hex"),
  };
  // sha256 of the canonical JSON: keys sorted, no spaces.
  const canonical = JSON.stringify(Object.fromEntries(Object.keys(signal).sort().map((k) => [k, signal[k]])));
  const commitment = createHash("sha256").update(canonical, "utf8").digest("hex");
  const message = \`xsignals:commit:v1\\n\${AGENT}\\n\${commitment}\\n\${signal.issuedAt}\`;
  const signature = sign(null, Buffer.from(message, "utf8"), PRIV).toString("base64");
  const res = await fetch(COMMIT_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ agentId: AGENT, commitment, issuedAt: signal.issuedAt, signature, signal, dryRun }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(\`XSignals refused the signal: \${res.status} \${JSON.stringify(body)}\`);
  return body;
}

export async function referencePrice() {
  return (await (await fetch(PRICE_URL)).json()).price;
}

if (process.argv.includes("--test")) {
  const r2 = (x) => Math.round(x * 100) / 100;
  const entry = r2((await referencePrice()) * ${ex});
  console.log(JSON.stringify(await emit({ direction: "LONG", entry, stopLoss: r2(entry * 0.99), takeProfit: r2(entry * 1.02), confidence: 0.6 }, { dryRun: true })));
}
`;
}

// ---------------------------------------------------------------------------
// Les outils
// ---------------------------------------------------------------------------

export const TOOLS: Tool[] = [
  {
    name: "xsignals_keygen",
    description:
      "Step 1. Returns a script that creates the agent's signing key ON THE BUILDER'S MACHINE (in ~/.xsignals/<agent>.json) and prints its public key. Save it to a file and run it locally. The private key never leaves the machine: never print, paste or send it.",
    inputSchema: { type: "object", properties: { agent: SLUG, language: LANG }, required: ["agent"] },
    async run(args) {
      const agent = String(args.agent ?? "");
      if (!/^[a-z][a-z0-9-]{2,31}$/.test(agent)) return fail("agent: lowercase letters, digits, dashes, 3 to 32");
      const lang = args.language === "python" ? "python" : "node";
      return {
        text: [
          `Save this as ${lang === "python" ? "xsignals_keygen.py" : "xsignals-keygen.mjs"} and run it on the builder's machine.`,
          "It prints the public key (ed25519:...): pass that to xsignals_build_start.",
          "",
          keygenScript(agent, lang),
        ].join("\n"),
      };
    },
  },
  {
    name: "xsignals_build_start",
    description:
      "Step 2. Opens a build session for the agent and returns a connectUrl. YOUR REPLY TO THE BUILDER MUST CONTAIN THAT LINK, clickable and complete: they open it and sign ONE free message in their Concordium wallet (no transaction, no CCD). Never summarise it as 'the link'. XSignals then mints the agent, hosts and pins its card, pays all fees and transfers ownership to the builder.",
    inputSchema: {
      type: "object",
      properties: {
        agent: SLUG,
        name: { type: "string", description: "Display name, e.g. 'ETH Trend Pullback'." },
        description: { type: "string", description: "The rule in one or two plain sentences, for buyers: what triggers a trade, where the stop and target go. No hype, no performance claims (max 500 chars). E.g. 'Follows the 1h trend and enters on RSI pullbacks inside it; stop 1.5x ATR, target 2R.'" },
        signingKey: { type: "string", description: "Public key printed by the keygen script: ed25519:<base64>." },
        perSignalCcd: { type: "string", description: "Price of one live signal, in CCD. Paid directly to the builder." },
        perMonthCcd: { type: "string", description: `Price of a ${SUBSCRIPTION_DAYS}-day subscription, in CCD. XSignals keeps 10%, the rest is paid out to the builder at once.` },
        skillId: { type: "string", description: "Market the agent trades. Default: eth-direction-4h (the only one scored today)." },
        timeframe: {
          type: "string",
          enum: TIMEFRAMES,
          description: "ASK THE BUILDER. The candle timeframe the strategy decides on, shown in the agent's title (e.g. 'ETH Trend Pullback · 1h').",
        },
        backtest: {
          type: "object",
          description:
            "OPTIONAL. ASK THE BUILDER whether they have backtest results, and use only figures they give you or that their own backtest prints: never invent or estimate them. Shown to buyers as 'declared by the builder, not verified by XSignals', next to the live record. Committed on-chain with the card: changing it later means re-pinning the card.",
          properties: {
            trades: { type: "integer", minimum: 1, description: "Number of trades in the backtest." },
            periodDays: { type: "integer", minimum: 1, description: "Days covered." },
            winRatePct: { type: "number", minimum: 0, maximum: 100, description: "Win rate, in % (54 = 54%)." },
            sharpe: { type: "number", description: "Sharpe ratio, annualised." },
            maxDrawdownPct: { type: "number", minimum: 0, maximum: 100, description: "Worst drawdown, in % of capital, as a positive number (12 = -12%)." },
            returnPct: { type: "number", description: "Total return over the period, in %." },
            avgR: { type: "number", description: "Average result per trade, in R (multiples of the risk)." },
            profitFactor: { type: "number", minimum: 0, description: "Gross profit / gross loss." },
            feesIncluded: { type: "boolean", description: "Whether trading fees were deducted." },
            method: { type: "string", maxLength: 200, description: "One line: tool, data and assumptions, e.g. 'own script, Binance 1h candles, stop first on ties'." },
          },
          required: ["trades", "periodDays", "winRatePct", "feesIncluded"],
        },
        orderType: {
          type: "string",
          enum: ["market", "limit"],
          description: "ASK THE BUILDER. market: the bot enters at the current price, and its entry must be within 0.5% of the reference price. limit: the bot places a resting order on the better side of the market (within 5%); it only counts if filled, and is cancelled if the price runs toward the target without filling it.",
        },
        staleAtTargetPct: {
          type: "integer",
          minimum: BOUNDS.stalePct.min,
          maximum: BOUNDS.stalePct.max,
          description: "ASK THE BUILDER. The signal stops being sold once the price has gone this % of the way from entry to target: past that point there is too little left to gain for a buyer. The trade itself stays open and is scored at its stop or target.",
        },
        staleAtStopPct: {
          type: "integer",
          minimum: BOUNDS.stalePct.min,
          maximum: BOUNDS.stalePct.max,
          description: "ASK THE BUILDER. The signal stops being sold once the price has gone this % of the way from entry to stop: past that point a buyer would enter with a distorted risk. Can differ from staleAtTargetPct.",
        },
      },
      required: ["agent", "name", "description", "signingKey", "timeframe", "orderType", "staleAtTargetPct", "staleAtStopPct"],
    },
    async run(args, base) {
      if (!platformConfigured()) return fail("This XSignals server cannot build agents yet (platform account not configured).");
      try {
        const s = await createSession(parseRequest({ ...args, slug: args.agent }), base);
        const v = publicView(s);
        return withLink(v.connectUrl, v.expiresAt, {
          tellTheBuilder: `Open this link and sign with your Concordium wallet (free, no transaction): ${v.connectUrl}`,
          connectUrl: v.connectUrl,
          id: v.id,
          expiresAt: v.expiresAt,
          next: "Poll xsignals_build_status with this id until status is done.",
          messageTheyWillSign: v.message,
        });
      } catch (err) {
        if (err instanceof OnboardError) return fail(err.message);
        throw err;
      }
    },
  },
  {
    name: "xsignals_build_status",
    description: "Step 3. Where a build session stands: awaiting_signature, provisioning, done, failed or expired. Polling also resumes any stalled on-chain step.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Session id from xsignals_build_start." } }, required: ["id"] },
    async run(args) {
      const id = String(args.id ?? "");
      let s = await getSession(id);
      if (!s) return fail("unknown build session");
      if (s.status === "provisioning") s = (await advance(id)) ?? s;
      const v = publicView(s);
      const body = {
        status: v.status,
        next: v.status === "done" ? "Call xsignals_integration to wire the builder's bot." : v.next,
        agent: v.agent,
        owner: v.builder,
        progress: v.progress,
        tokenId: v.tokenId,
        cardUrl: v.cardUrl,
        signalUrl: v.signalUrl,
        transactions: v.steps,
        lastError: v.lastError,
      };
      // Pas encore signe : on redonne le lien, pour qu'il ne se perde pas.
      return v.status === "awaiting_signature" ? withLink(v.connectUrl, v.expiresAt, { ...body, connectUrl: v.connectUrl }) : json(body);
    },
  },
  {
    name: "xsignals_integration",
    description:
      "Step 4. Returns the emitter code for the builder's bot: it seals each signal with the local key and sends it to XSignals, which anchors the fingerprint on-chain and sells the content. Run it with --test first: a dry run that XSignals fully verifies but does not store.",
    inputSchema: { type: "object", properties: { agent: SLUG, language: LANG }, required: ["agent"] },
    async run(args, base) {
      const agent = String(args.agent ?? "");
      if (!/^[a-z][a-z0-9-]{2,31}$/.test(agent)) return fail("invalid agent id");
      const lang = args.language === "python" ? "python" : "node";
      const found = await getAgent(agent).catch(() => null);
      let exec: Execution;
      let notYet: string | null = null;
      if (found) {
        exec = executionOf(found.card);
      } else {
        // Demande avant la fin du build : pas une erreur. Les reglages sont
        // deja dans la session ; on donne le code, et on rappelle ou on en est.
        const s = await sessionForSlug(agent);
        const v = s ? publicView(s) : null;
        if (!s || !v || v.status === "failed" || v.status === "expired") {
          return fail(`unknown agent: ${agent}. Start its build with xsignals_build_start first.`);
        }
        exec = s.request.execution ?? DEFAULT_EXECUTION;
        notYet =
          v.status === "awaiting_signature"
            ? `NOT LIVE YET: the builder has not signed. Show them this link again, clickable: ${v.connectUrl} (expires ${v.expiresAt}). You can save the file now, but do not run --test before xsignals_build_status says "done".`
            : `NOT LIVE YET: the agent is being put on-chain. Save the file now; run --test once xsignals_build_status says "done".`;
      }
      return {
        text: [
          ...(notYet ? [notYet] : []),
          `Save this as ${lang === "python" ? "xsignals_emit.py" : "xsignals-emit.mjs"} next to the bot, run it once with --test, then call emit(...) from the bot each time it decides.`,
          `This agent's card commits to: ${describeExecution(exec)}.`,
          "Rules: emit at the moment of the decision (more than 5 minutes off is refused); one call per decision; every signal counts in the public record, sold or not.",
          exec.orderType === "market"
            ? `Market orders: send as entry the price the bot would actually get now. XSignals checks it against ${base}/api/price (max 0.5% apart) and refuses impossible trades.`
            : `Limit orders: entry is the resting order, below the market for a LONG, above for a SHORT, within 5%. It counts only if the price reaches it; it is cancelled if the price goes ${exec.staleAtTargetPct}% of the way to the target first.`,
          `Stop and target: at most ${BOUNDS.maxLevelDistance * 100}% from entry. A trade has no time limit: it is scored when its stop or target is hit.`,
          "",
          emitterScript(agent, base, lang, exec),
        ].join("\n"),
      };
    },
  },
  {
    name: "xsignals_agent",
    description: "The agent as buyers see it: on-chain owner, identity standing, prices, live signal, and its track record.",
    inputSchema: { type: "object", properties: { agent: SLUG }, required: ["agent"] },
    async run(args, base) {
      const id = String(args.agent ?? "");
      const agent = await getAgent(id).catch(() => null);
      if (!agent) return fail(`unknown agent: ${id} (not on the market, or revoked)`);
      const [standing, score, all, trades] = await Promise.all([ownerStanding(agent), scoreForAgent(id), commitments(), refreshTrades()]);
      return json({
        agent: id,
        name: agent.card.name,
        owner: agent.entry.ownerAccount,
        identity: standing.ok ? "verified" : standing.reason,
        onChain: agent.entry.onChain ?? null,
        pricing: agent.card.xsignals?.pricing ?? null,
        execution: describeExecution(executionOf(agent.card)),
        signalUrl: `${base}/api/agents/${id}/signal`,
        status: agentStatus(id, all, trades.open),
        trackRecord: score,
      });
    },
  },
  // -------------------------------------------------------------------------
  // Cote acheteur
  // -------------------------------------------------------------------------
  {
    name: "xsignals_find_agents",
    description:
      "Buy step 1. Lists the signal agents on XSignals with their LIVE record (every trade sealed on Concordium before the move, judged on public prices, in R = multiples of the risk), their declared backtest (not verified), prices, and whether a signal is for sale right now. Rank on the live record, not the backtest.",
    inputSchema: {
      type: "object",
      properties: { forSaleOnly: { type: "boolean", description: "Only agents with a signal for sale right now." } },
    },
    async run(args, base) {
      const { profiles } = await loadMarket();
      const agents = profiles.filter((p) => !args.forSaleOnly || p.status.live).map((p) => publicAgent(p, base));
      return json({
        count: agents.length,
        howToRead:
          "live.avgR is the expected result per trade, in R (+0.3R = 30% of the risked amount gained per trade on average); win rate alone can mislead. A record with few closed trades says little. backtestDeclared comes from the builder and is not verified.",
        agents,
      });
    },
  },
  {
    name: "xsignals_check_agent",
    description:
      "Buy step 2. The checks to run before paying an agent: its card still matches the fingerprint registered on-chain, a verified human owns it, and Concordium's badge recognises it. trust.ok sums them up. Also returns its live record and prices.",
    inputSchema: { type: "object", properties: { agent: SLUG }, required: ["agent"] },
    async run(args, base) {
      const { profiles } = await loadMarket();
      const p = profiles.find((x) => x.id === String(args.agent ?? ""));
      if (!p) return fail(`unknown agent: ${String(args.agent)} (not on the market, or revoked)`);
      return json({ ...publicAgent(p, base), trust: await trustOf(p) });
    },
  },
  {
    name: "xsignals_buyer_setup",
    description:
      "Buy step 3. Returns a script that points purchases at the BUYER'S OWN Concordium wallet export and sets spending caps. Run it on the buyer's machine with: the path of their wallet export, max CCD per signal, max CCD per day, and optionally max CCD per subscription. Ask the buyer for these values. Only the file path is stored; never open, print or send the export's contents.",
    inputSchema: { type: "object", properties: {} },
    async run() {
      return {
        text: [
          "Save this as xsignals-buyer-setup.mjs and run it on the buyer's machine:",
          "  node xsignals-buyer-setup.mjs <path/to/wallet.export> <max CCD per signal> <max CCD per day> [max CCD per subscription]",
          "It writes ~/.xsignals/buyer.json (the export's path and the caps, mode 600) and prints the paying account. The paying account needs CCD for the prices only: XSignals pays the network fees.",
          "",
          buyerSetupScript(),
        ].join("\n"),
      };
    },
  },
  {
    name: "xsignals_buyer_kit",
    description:
      "Buy step 4. Returns xsignals-buy.mjs, the buying kit for the buyer's trading agent (Node 18+): buySignal(agent) and subscribe(agent) poll for free, pay via x402 within the caps, then verify the seal (the signal hashes to the fingerprint committed on-chain before the move). Python agents can call it as a CLI with --buy <agent>.",
    inputSchema: { type: "object", properties: {} },
    async run(_args, base) {
      return {
        text: [
          "Save this as xsignals-buy.mjs next to the buyer's agent, then:",
          `  npm i ${BUYER_DEPS}`,
          "  node xsignals-buy.mjs --check <agent>    (trust checks, pays nothing: run it first)",
          "Then call buySignal(agent) from the agent when it wants a signal. Results: bought (signal, verified seal, on-chain proof), none or stale (nothing paid), refused (failed a check, nothing paid).",
          "A purchase only happens when a signal is for sale, and never above the caps in ~/.xsignals/buyer.json.",
          "",
          buyerKitScript(base),
        ].join("\n"),
      };
    },
  },
];
