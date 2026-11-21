import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AccountAddress, verifyMessageSignature, type AccountTransactionSignature } from "@concordium/web-sdk";
import { checkBadge } from "./badge";
import {
  grpcClient,
  mintedTokenId,
  platformAccount,
  prepareContractUpdate,
  TRANSFER_EXPIRY_MINUTES,
  txState,
  type BuiltUpdate,
} from "./chain";
import { agentOf, callTool, MCP_NETWORK } from "./concordium-mcp";
import { claimRecord, getRecord, listings, putCard, putListing, putRecord, withLock } from "./store";
import { describeBacktest, parseBacktest, type Backtest } from "./backtest";
import { DEFAULT_EXECUTION, describeExecution, parseExecution, type Execution } from "./execution";
import { DEFAULT_MONTHLY_CCD, DEFAULT_PRICE_CCD } from "./x402";

/**
 * Build : mettre un agent sur le marche en un geste.
 *
 *   1. Le MCP du builder ouvre une SESSION : nom, prix, cle publique de
 *      scellement (generee sur sa machine). Il recoit un lien.
 *   2. Le builder ouvre le lien et signe UN message dans son wallet. Gratuit :
 *      aucune transaction, aucun CCD.
 *   3. La plateforme fait tout le reste, et paie les frais : elle frappe
 *      l'agent, badge sa carte (proprietaire = le builder), l'heberge,
 *      epingle son empreinte on-chain, puis TRANSFERE le NFT au builder.
 *
 * A la fin, le builder possede son agent. La plateforme ne garde aucun droit
 * dessus : elle ne pourrait ni le revoquer ni changer sa carte.
 *
 * Chaque transaction suit le motif des reversements : hash ecrit AVANT
 * l'envoi, chaine interrogee avant tout renvoi. Une panne au milieu ne peut
 * donc pas frapper deux agents.
 */

export const SESSION_MINUTES = 15;
const TABLE = "onboarding";

export type SessionRequest = {
  slug: string;
  name: string;
  description: string;
  skillId: string;
  skillName: string;
  signingKey: string;
  perSignalCcd: string;
  perMonthCcd: string;
  /** Comment ses signaux s'executent. Absent des sessions d'avant ce reglage. */
  execution?: Execution;
  /** L'unite de temps de la strategie, pour sa presentation ("1h"). */
  timeframe?: string;
  /** Le backtest declare par le builder, s'il en donne un. */
  backtest?: Backtest | null;
};

type TxStep = { hash: string; at: number };

export type Session = {
  id: string;
  status: "awaiting_signature" | "provisioning" | "done" | "failed";
  createdAt: string;
  expiresAt: string;
  baseUrl: string;
  request: SessionRequest;
  builder?: string;
  tx: { register?: TxStep; setUri?: TxStep; transfer?: TxStep };
  tokenId?: string;
  tokenAddress?: string;
  cardSha?: string;
  pinned?: boolean;
  transferred?: boolean;
  lastError?: string;
  doneAt?: string;
};

export class OnboardError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Une erreur qui ne se reglera pas en reessayant. */
class Fatal extends Error {}

// ---------------------------------------------------------------------------
// Creer une session
// ---------------------------------------------------------------------------

const PRICE = /^\d{1,7}(\.\d{1,6})?$/;
export const TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "2h", "4h", "12h", "1d", "1w"];

function str(v: unknown, what: string, re: RegExp, max: number): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > max || !re.test(s)) throw new OnboardError(`invalid ${what}`);
  return s;
}

function price(v: unknown, fallback: string, what: string): string {
  const s = v === undefined || v === null || v === "" ? fallback : String(v).trim();
  if (!PRICE.test(s) || Number(s) <= 0) throw new OnboardError(`${what}: an amount in CCD > 0, at most 6 decimals`);
  return s;
}

export function parseRequest(body: Record<string, unknown>): SessionRequest {
  const signingKey = str(body.signingKey, "signingKey (ed25519:<base64 of 32 bytes>)", /^ed25519:[A-Za-z0-9+/]{43}=$/, 60);
  if (Buffer.from(signingKey.slice(8), "base64").length !== 32) throw new OnboardError("signingKey: 32 bytes expected");
  return {
    slug: str(body.slug, "slug (lowercase letters, digits, dashes, 3 to 32)", /^[a-z][a-z0-9-]{2,31}$/, 32),
    name: str(body.name, "name", /^[^\n\r"]+$/, 60),
    description: str(body.description, "description", /^[\s\S]+$/, 500),
    skillId: str(body.skillId ?? "eth-direction-4h", "skillId", /^[a-z0-9][a-z0-9-]{2,47}$/, 48),
    skillName: str(body.skillName ?? body.name, "skillName", /^[^\n\r]+$/, 80),
    signingKey,
    perSignalCcd: price(body.perSignalCcd, DEFAULT_PRICE_CCD, "perSignalCcd"),
    perMonthCcd: price(body.perMonthCcd, DEFAULT_MONTHLY_CCD, "perMonthCcd"),
    backtest: (() => {
      try {
        return parseBacktest(body.backtest);
      } catch (err) {
        throw new OnboardError((err as Error).message);
      }
    })(),
    timeframe: (() => {
      const tf = String(body.timeframe ?? "").trim();
      if (!TIMEFRAMES.includes(tf)) throw new OnboardError(`timeframe: one of ${TIMEFRAMES.join(", ")}`);
      return tf;
    })(),
    execution: (() => {
      try {
        return parseExecution(body);
      } catch (err) {
        throw new OnboardError((err as Error).message);
      }
    })(),
  };
}

/** Les slugs deja pris par les agents de demo, en fichier. */
function demoSlugs(): Set<string> {
  const out = new Set<string>();
  for (const f of ["registry.mock.json", "registry.chain.json"]) {
    const p = join(process.cwd(), ".data", f);
    if (!existsSync(p)) continue;
    for (const e of JSON.parse(readFileSync(p, "utf8")) as { tokenId: string; agent?: string }[]) {
      out.add(e.agent ?? e.tokenId);
    }
  }
  return out;
}

export async function createSession(req: SessionRequest, baseUrl: string): Promise<Session> {
  if (demoSlugs().has(req.slug) || (await listings()).some((l) => l.agent === req.slug)) {
    throw new OnboardError(`the name "${req.slug}" is already taken`, 409);
  }

  const now = Date.now();
  const s: Session = {
    id: randomBytes(16).toString("hex"),
    status: "awaiting_signature",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_MINUTES * 60_000).toISOString(),
    baseUrl: baseUrl.replace(/\/+$/, ""),
    request: req,
    tx: {},
  };

  // Reserve le slug. Une reservation d'une session expiree et non aboutie se reprend.
  if (!(await claimRecord("slug-claims", req.slug, s.id))) {
    const holder = await getSession(String(await getRecord<string>("slug-claims", req.slug)));
    const free = !holder || holder.status === "failed" || (holder.status === "awaiting_signature" && expired(holder));
    if (!free) throw new OnboardError(`the name "${req.slug}" is being built in another session`, 409);
    await putRecord("slug-claims", req.slug, s.id);
  }
  await save(s);
  return s;
}

export const getSession = (id: string) =>
  /^[0-9a-f]{32}$/.test(id) ? getRecord<Session>(TABLE, id) : Promise.resolve(null);

/**
 * Contourne un bug de build_transfer (MCP officiel du registre Concordium) :
 * il encode le token_id deux fois -- [09][08][8 octets] au lieu de [08][8 octets]
 * -- et le contrat rejette le parametre (ParseError, -2147483648). build_revoke
 * l'encode correctement. On retire la longueur en trop, et seulement dans ce cas
 * exact : si le MCP est corrige, le parametre passe tel quel.
 *
 * Parametre attendu : 0100 (un transfert) | 08 + id u64 LE | 01 (montant) |
 * 00 + compte (from) | 00 + compte (to) | 0000 (data) = 80 octets.
 */
export function fixTransferParam(built: BuiltUpdate): BuiltUpdate {
  const h = built.parameter_hex.toLowerCase();
  if (h.startsWith("01000908") && h.length === 81 * 2) return { ...built, parameter_hex: "0100" + h.slice(6) };
  return built;
}

/** La derniere session de build ouverte pour ce nom d'agent, s'il y en a une. */
export async function sessionForSlug(slug: string): Promise<Session | null> {
  const id = await getRecord<string>("slug-claims", slug);
  return id ? getSession(String(id)) : null;
}
const save = (s: Session) => putRecord(TABLE, s.id, s);
const expired = (s: Session) => Date.now() > Date.parse(s.expiresAt);

// ---------------------------------------------------------------------------
// Le message signe
// ---------------------------------------------------------------------------

/**
 * Ce que le builder lit dans son wallet, et ce qu'il signe.
 *
 * Tout ce qui l'engage y figure en clair : le nom, la cle qui scellera ses
 * signaux, ses prix. Le serveur ne recoit jamais ce texte du navigateur : il
 * le RECONSTRUIT depuis la session. Une page truquee qui afficherait d'autres
 * prix produirait donc une signature invalide.
 */
export function messageFor(s: Session): string {
  const r = s.request;
  return [
    `XSignals Build: put the agent "${r.name}" (${r.slug}) on-chain in my name.`,
    "",
    `Signal signing key: ${r.signingKey}`,
    `Price: ${r.perSignalCcd} CCD per signal, ${r.perMonthCcd} CCD per month`,
    ...(r.timeframe ? [`Strategy: ETH, ${r.timeframe} timeframe`] : []),
    `Orders: ${describeExecution(r.execution ?? DEFAULT_EXECUTION)}`,
    ...(r.backtest ? [`Backtest (my own figures): ${describeBacktest(r.backtest)}`] : []),
    `Network: Concordium ${MCP_NETWORK}`,
    `Session: ${s.id}`,
    `Valid until: ${s.expiresAt}`,
    "",
    "Signing is free and sends no transaction.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// La signature
// ---------------------------------------------------------------------------

export async function confirmSession(id: string, account: string, signature: unknown): Promise<Session> {
  const s = await getSession(id);
  if (!s) throw new OnboardError("unknown build session", 404);
  if (s.status !== "awaiting_signature") throw new OnboardError("this build session has already been signed", 409);
  if (expired(s)) throw new OnboardError("this build session has expired: start a new build from your assistant", 410);

  let address;
  try {
    address = AccountAddress.fromBase58(account);
  } catch {
    throw new OnboardError("invalid Concordium account");
  }

  // 1. Le visiteur controle-t-il ce compte ?
  let info;
  try {
    info = await grpcClient().getAccountInfo(address);
  } catch {
    throw new OnboardError("no such account on this network", 404);
  }
  let valid = false;
  try {
    valid = await verifyMessageSignature(messageFor(s), signature as AccountTransactionSignature, info);
  } catch {
    valid = false;
  }
  if (!valid) throw new OnboardError("invalid signature for this account and message", 401);

  // 2. Un humain verifie est-il derriere ?
  const badge = await checkBadge(account);
  if (badge.status === "unknown") throw new OnboardError(`identity could not be read right now: ${badge.reason}`, 503);
  if (badge.status !== "verified") throw new OnboardError(`identity not accepted: ${badge.reason}`, 403);

  // 3. Une seule signature par session, meme si deux arrivent ensemble.
  if (!(await claimRecord("onboarding-signed", id, account))) {
    throw new OnboardError("this build session has already been signed", 409);
  }
  s.builder = account;
  s.status = "provisioning";
  await save(s);
  return s;
}

// ---------------------------------------------------------------------------
// Le travail de la plateforme
// ---------------------------------------------------------------------------

/**
 * Une transaction, au plus une fois.
 *   - deja envoyee et reussie : on passe
 *   - en cours, ou absente mais pas encore expiree : on attend
 *   - rejetee : erreur definitive
 *   - absente apres expiration : elle ne sera jamais incluse, on refait
 */
async function once(s: Session, key: keyof Session["tx"], build: () => Promise<BuiltUpdate>): Promise<boolean> {
  const prev = s.tx[key];
  if (prev) {
    const state = await txState(prev.hash);
    if (state === "success") return true;
    if (state === "failed") throw new Fatal(`${key} rejetee on-chain (${prev.hash})`);
    const deadline = prev.at + (TRANSFER_EXPIRY_MINUTES + 1) * 60_000;
    if (state === "pending" || Date.now() < deadline) return false;
  }
  const prepared = await prepareContractUpdate(platformAccount(), await build());
  s.tx[key] = { hash: prepared.hash, at: Date.now() };
  await save(s);
  await prepared.send();
  const state = await txState(prepared.hash);
  if (state === "failed") throw new Fatal(`${key} rejetee on-chain (${prepared.hash})`);
  return state === "success";
}

export function cardUrl(s: Session): string {
  return `${s.baseUrl}/a/${s.request.slug}.json`;
}

/** La carte de l'agent, avant le badge. */
function draftCard(s: Session) {
  const r = s.request;
  return {
    name: r.name,
    description: r.description,
    skills: [{ id: r.skillId, name: r.skillName, description: r.description, tags: ["trading", "signals"] }],
    provider: { organization: "XSignals", url: s.baseUrl },
    services: {
      signal: `${s.baseUrl}/api/agents/${r.slug}/signal`,
      subscribe: `${s.baseUrl}/api/agents/${r.slug}/subscribe`,
    },
    url: cardUrl(s),
    xsignals: {
      signingKey: r.signingKey,
      pricing: { perSignalCcd: r.perSignalCcd, perMonthCcd: r.perMonthCcd },
      execution: r.execution ?? DEFAULT_EXECUTION,
      ...(r.timeframe ? { strategy: { asset: "ETH", timeframe: r.timeframe } } : {}),
      ...(r.backtest ? { backtest: { ...r.backtest, source: "declared by the builder" } } : {}),
    },
  };
}

/**
 * Fait avancer le build aussi loin que possible. Reprenable : chaque
 * etape est enregistree, et un deuxieme appel reprend la ou le premier s'est
 * arrete (panne, delai depasse, transaction pas encore finalisee).
 */
export async function advance(id: string): Promise<Session | null> {
  const ran = await withLock(`onboard:${id}`, 4 * 60_000, async () => {
    const s = await getSession(id);
    if (!s || s.status !== "provisioning" || !s.builder) return s;
    const platform = platformAccount();
    try {
      // 1. Frapper l'agent. La plateforme signe et paie.
      if (!s.tokenId) {
        const done = await once(s, "register", () =>
          callTool<BuiltUpdate>("build_register", { sender: platform.address }),
        );
        if (!done) return s;
        s.tokenId = await mintedTokenId(s.tx.register!.hash);
        const on = await agentOf(s.tokenId);
        if (!on) throw new Error(`agent ${s.tokenId} frappe mais pas encore lisible`);
        s.tokenAddress = on.token_address;
        await save(s);
      }

      // 2. La carte, badgee au nom du VENDEUR, puis hebergee aux octets pres.
      if (!s.cardSha) {
        const badged = await callTool<{ agent_card_json: string; metadata_hash_hex: string }>("build_agent_badge", {
          card_json: JSON.stringify(draftCard(s)),
          owner_account: s.builder,
          token_id: s.tokenId,
        });
        const json = badged.agent_card_json;
        if (JSON.parse(json).xsignals?.signingKey !== s.request.signingKey) {
          throw new Fatal("le badge a supprime la cle de scellement");
        }
        const sha = createHash("sha256").update(Buffer.from(json, "utf8")).digest("hex");
        if (sha !== badged.metadata_hash_hex) throw new Fatal("empreinte de la carte incoherente");
        await putCard(s.request.slug, json);
        s.cardSha = sha;
        await save(s);
      }

      // 3. Epingler l'URL et l'empreinte de la carte on-chain.
      const pinned = await once(s, "setUri", () =>
        callTool<BuiltUpdate>("build_set_agent_uri", {
          token_id: Number(s.tokenId),
          agent_uri: cardUrl(s),
          metadata_hash_hex: s.cardSha,
          sender: platform.address,
        }),
      );
      if (!pinned) return s;
      if (!s.pinned) {
        s.pinned = true;
        await save(s);
      }

      // 4. Rendre l'agent a son proprietaire. Apres ca, la plateforme n'a plus la main.
      if (s.builder !== platform.address) {
        const moved = await once(s, "transfer", () =>
          callTool<BuiltUpdate>("build_transfer", {
            token_id: Number(s.tokenId),
            from: platform.address,
            to: s.builder,
            sender: platform.address,
          }).then(fixTransferParam),
        );
        if (!moved) return s;
      }
      s.transferred = true;

      // 5. L'agent entre sur le marche.
      await putListing({
        agent: s.request.slug,
        tokenId: s.tokenId!,
        tokenAddress: s.tokenAddress!,
        skills: [s.request.skillId],
        createdAt: new Date().toISOString(),
      });
      s.status = "done";
      s.doneAt = new Date().toISOString();
      s.lastError = undefined;
      await save(s);
      return s;
    } catch (err) {
      s.lastError = err instanceof Error ? err.message : String(err);
      if (err instanceof Fatal) s.status = "failed";
      await save(s);
      return s;
    }
  });
  return ran ?? (await getSession(id));
}

/** Ce que le MCP et la page voient d'une session. Rien de secret dedans. */
export function publicView(s: Session) {
  const r = s.request;
  const next =
    s.status === "awaiting_signature"
      ? expired(s)
        ? "expired: start a new build"
        : "open connectUrl and sign the message in your Concordium wallet"
      : s.status === "provisioning"
        ? "putting the agent on-chain, poll again in a few seconds"
        : s.status === "done"
          ? "done: emit signals with your signing key"
          : "failed: see lastError";
  return {
    id: s.id,
    status: s.status === "awaiting_signature" && expired(s) ? "expired" : s.status,
    next,
    agent: r.slug,
    name: r.name,
    pricing: { perSignalCcd: r.perSignalCcd, perMonthCcd: r.perMonthCcd },
    execution: r.execution ?? DEFAULT_EXECUTION,
    orders: describeExecution(r.execution ?? DEFAULT_EXECUTION),
    backtest: r.backtest ? describeBacktest(r.backtest) : null,
    signingKey: r.signingKey,
    expiresAt: s.expiresAt,
    connectUrl: `${s.baseUrl}/connect/${s.id}`,
    message: messageFor(s),
    builder: s.builder ?? null,
    steps: {
      register: s.tx.register?.hash ?? null,
      setUri: s.tx.setUri?.hash ?? null,
      transfer: s.tx.transfer?.hash ?? null,
    },
    progress: { minted: !!s.tokenId, pinned: !!s.pinned, transferred: !!s.transferred },
    tokenId: s.tokenId ?? null,
    tokenAddress: s.tokenAddress ?? null,
    cardUrl: s.cardSha ? cardUrl(s) : null,
    signalUrl: s.status === "done" ? `${s.baseUrl}/api/agents/${r.slug}/signal` : null,
    commitUrl: `${s.baseUrl}/api/commit`,
    lastError: s.lastError ?? null,
  };
}
