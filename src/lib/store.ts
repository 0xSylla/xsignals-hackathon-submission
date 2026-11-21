import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Signal } from "./signal";

/**
 * Le stockage.
 *
 * Avant : un fichier JSON sur le disque, partage entre le bot et le serveur.
 * Ca ne marchait que parce que les deux tournaient sur la meme machine, et
 * Vercel n'a pas de disque inscriptible. En production, rien n'etait garde.
 *
 * Maintenant : des COLLECTIONS (listes et tables), jamais un document unique
 * reecrit en entier. Avec un seul document, deux ecritures simultanees -- un
 * abonnement et un engagement -- se lisent l'une l'autre puis s'ecrasent, et
 * l'une des deux disparait. Une liste ou une table encaissent ca nativement.
 *
 * Deux implementations derriere la meme interface :
 *   - Upstash Redis, des que ses variables sont presentes (production)
 *   - un fichier local sinon (developpement, scripts)
 */

// ---------------------------------------------------------------------------
// Les donnees
// ---------------------------------------------------------------------------

/** Une enveloppe deposee : public, c'est ce qui est grave on-chain. */
export type Commitment = {
  commitment: string;      // sha256 du signal
  agentId: string;
  issuedAt: string;
  txHash: string | null;   // la transaction Concordium qui l'a gravee
  /** L'execution engagee par la carte au moment de l'emission. */
  orderType?: "market" | "limit";
  staleAtTargetPct?: number;
  staleAtStopPct?: number;
  /** Le prix du marche a l'emission : sert a annuler un limit que le marche a laisse derriere lui. */
  referencePrice?: number;
  /** Ancien modele, a echeance fixe. Seuls les engagements d'avant le prix-seul en ont une. */
  horizonHours?: number;
};

/** Le contenu de l'enveloppe, garde par la plateforme jusqu'a la vente ou l'echeance. */
export type SealedSignal = { commitment: string; signal: Signal };

/** Comment le trade s'est termine. */
/** unfilled : un ordre limit jamais rempli avant peremption. Ni gagne ni perdu, hors bilan. */
export type Outcome = "target" | "stop" | "expired" | "unfilled";

export type Resolution = {
  commitment: string;
  outcome: Outcome;
  exitPrice: number;
  /** Multiple de risque realise : +RR si objectif, -1 si stop, variable si expire. */
  r: number;
  correct: boolean;
  /** Quand on l'a constate. */
  resolvedAt: string;
  /** Quand le marche l'a tranche : la bougie du stop ou de l'objectif. Absent des anciens verdicts. */
  closedAt?: string;
};

export type Refusal = { at: string; agentId: string; reason: string };

/** Un abonnement : 30 jours de signaux d'un agent, payes a la plateforme. */
export type Subscription = {
  id: string;
  agentId: string;
  /** Le compte qui a paye. C'est lui qui est abonne. */
  subscriber: string;
  startsAt: string;
  expiresAt: string;
  /** Montants en microCCD. */
  paid: string;
  fee: string;
  sellerShare: string;
  paymentTx: string;
  /** sha256 du jeton d'acces : le jeton lui-meme n'est jamais stocke. */
  tokenHash: string;
};

/**
 * Ce que la plateforme doit a un vendeur.
 *
 * Ecrit AVANT l'envoi : si le serveur tombe entre l'encaissement et le
 * reversement, la dette reste visible et sera reglee au prochain passage.
 * Un reversement ne se perd jamais.
 */
export type Payout = {
  id: string;
  subscriptionId: string;
  agentId: string;
  to: string;
  amount: string; // microCCD
  status: "due" | "sent";
  /** Hash de la DERNIERE tentative, ecrit AVANT l'envoi : on verifie, on ne renvoie pas a l'aveugle. */
  txHash: string | null;
  attemptAt: string | null;
  createdAt: string;
  sentAt: string | null;
  lastError: string | null;
};

// ---------------------------------------------------------------------------
// L'interface de stockage
// ---------------------------------------------------------------------------

interface Kv {
  /** Ajoute en fin de liste. */
  push(list: string, value: unknown): Promise<void>;
  list<T>(list: string): Promise<T[]>;
  /** Ecrit une entree de table. */
  hset(table: string, key: string, value: unknown): Promise<void>;
  /** Ecrit seulement si la cle n'existe pas. Renvoie true si on a ecrit. */
  hsetnx(table: string, key: string, value: unknown): Promise<boolean>;
  hget<T>(table: string, key: string): Promise<T | null>;
  hall<T>(table: string): Promise<Record<string, T>>;
  hdel(table: string, key: string): Promise<void>;
}

// --- Redis (Upstash) --------------------------------------------------------

function redisKv(url: string, token: string): Kv {
  // Import paresseux : en local sans Redis, le paquet n'est jamais charge.
  let client: Promise<import("@upstash/redis").Redis> | null = null;
  // automaticDeserialization coupe : Upstash decoderait le JSON une premiere
  // fois, et nous une seconde -- fatal pour une valeur qui est une simple chaine.
  const redis = () =>
    (client ??= import("@upstash/redis").then(
      ({ Redis }) => new Redis({ url, token, automaticDeserialization: false }),
    ));
  // Un prefixe a part pour les tests : la base est partagee avec la production.
  const prefix = process.env.XSIGNALS_KV_PREFIX || "xsignals";
  const k = (name: string) => `${prefix}:${name}`;

  return {
    async push(list, value) {
      await (await redis()).rpush(k(list), JSON.stringify(value));
    },
    async list<T>(list: string) {
      const raw = await (await redis()).lrange<string | T>(k(list), 0, -1);
      return raw.map((v) => (typeof v === "string" ? (JSON.parse(v) as T) : v));
    },
    async hset(table, key, value) {
      await (await redis()).hset(k(table), { [key]: JSON.stringify(value) });
    },
    async hsetnx(table, key, value) {
      return (await (await redis()).hsetnx(k(table), key, JSON.stringify(value))) === 1;
    },
    async hget<T>(table: string, key: string) {
      const v = await (await redis()).hget<string | T>(k(table), key);
      if (v === null || v === undefined) return null;
      return typeof v === "string" ? (JSON.parse(v) as T) : v;
    },
    async hall<T>(table: string) {
      // Sans deserialisation automatique, Upstash renvoie [cle, valeur, cle, valeur...].
      const raw = ((await (await redis()).hgetall<Record<string, unknown>>(k(table))) as unknown) ?? {};
      const pairs: [string, unknown][] = [];
      if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([String(raw[i]), raw[i + 1]]);
      else pairs.push(...Object.entries(raw as Record<string, unknown>));
      return Object.fromEntries(pairs.map(([key, v]) => [key, typeof v === "string" ? (JSON.parse(v) as T) : (v as T)]));
    },
    async hdel(table, key) {
      await (await redis()).hdel(k(table), key);
    },
  };
}

// --- Fichier local ----------------------------------------------------------

type FileDb = { lists: Record<string, unknown[]>; tables: Record<string, Record<string, unknown>> };

function fileKv(file: string): Kv {
  const read = (): FileDb => {
    if (!existsSync(file)) return { lists: {}, tables: {} };
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      // Ancien format (un document plat) : on le reprend tel quel en listes.
      if (!raw.lists && !raw.tables) {
        const { sealed = [], ...lists } = raw as Record<string, unknown[]>;
        const tables: FileDb["tables"] = { sealed: {} };
        for (const s of sealed as SealedSignal[]) tables.sealed[s.commitment] = s;
        const resolutions: Record<string, unknown> = {};
        for (const r of (lists.resolutions ?? []) as Resolution[]) resolutions[r.commitment] = r;
        delete lists.resolutions;
        tables.resolutions = resolutions;
        return { lists, tables };
      }
      return { lists: raw.lists ?? {}, tables: raw.tables ?? {} };
    } catch {
      return { lists: {}, tables: {} };
    }
  };
  const write = (db: FileDb) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(db, null, 2), "utf8");
  };
  // Un seul processus en local : lire-modifier-ecrire en synchrone suffit.
  const change = (fn: (db: FileDb) => void) => {
    const db = read();
    fn(db);
    write(db);
  };

  return {
    async push(list, value) {
      change((db) => void (db.lists[list] ??= []).push(value));
    },
    async list<T>(list: string) {
      return (read().lists[list] ?? []) as T[];
    },
    async hset(table, key, value) {
      change((db) => void ((db.tables[table] ??= {})[key] = value));
    },
    async hsetnx(table, key, value) {
      let wrote = false;
      change((db) => {
        const t = (db.tables[table] ??= {});
        if (!(key in t)) {
          t[key] = value;
          wrote = true;
        }
      });
      return wrote;
    },
    async hget<T>(table: string, key: string) {
      return ((read().tables[table] ?? {})[key] as T) ?? null;
    },
    async hall<T>(table: string) {
      return (read().tables[table] ?? {}) as Record<string, T>;
    },
    async hdel(table, key) {
      change((db) => void delete (db.tables[table] ?? {})[key]);
    },
  };
}

// --- Choix de l'implementation ---------------------------------------------

/** Vercel nomme les variables KV_*, Upstash les nomme UPSTASH_REDIS_* : on accepte les deux. */
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "";
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "";

export const STORE_BACKEND: "redis" | "file" = REDIS_URL && REDIS_TOKEN ? "redis" : "file";

const kv: Kv =
  STORE_BACKEND === "redis"
    ? redisKv(REDIS_URL, REDIS_TOKEN)
    : fileKv(join(process.cwd(), ".data", "db.json"));

// ---------------------------------------------------------------------------
// L'API metier
// ---------------------------------------------------------------------------

export const addCommitment = (c: Commitment) => kv.push("commitments", c);
export const commitments = () => kv.list<Commitment>("commitments");

export const sealSignal = (s: SealedSignal) => kv.hset("sealed", s.commitment, s);
export const sealedOf = (commitment: string) => kv.hget<SealedSignal>("sealed", commitment);

/** Une seule resolution par engagement, meme si deux tournees de score se croisent. */
export const addResolution = (r: Resolution) => kv.hsetnx("resolutions", r.commitment, r);

export const addRefusal = (r: Refusal) => kv.push("refusals", r);

export const putSubscription = (s: Subscription) => kv.hset("subscriptions", s.id, s);
export const subscriptions = async () => Object.values(await kv.hall<Subscription>("subscriptions"));

export const putPayout = (p: Payout) => kv.hset("payouts", p.id, p);
export const getPayout = (id: string) => kv.hget<Payout>("payouts", id);

/**
 * Un verrou. Pris par hsetnx, donc par un seul a la fois, meme entre deux
 * serveurs. Un verrou plus vieux que `staleMs` est repris : un processus mort
 * ne doit pas bloquer une dette pour toujours.
 */
export async function withLock<T>(key: string, staleMs: number, fn: () => Promise<T>): Promise<T | null> {
  const now = Date.now();
  if (!(await kv.hsetnx("locks", key, now))) {
    const held = await kv.hget<number>("locks", key);
    if (held !== null && now - held < staleMs) return null;
    await kv.hset("locks", key, now);
  }
  try {
    return await fn();
  } finally {
    await kv.hdel("locks", key);
  }
}
export const payouts = async () => Object.values(await kv.hall<Payout>("payouts"));

/** Table generique pour les donnees de session (inscriptions en cours, etc.). */
export const putRecord = (table: string, key: string, value: unknown) => kv.hset(table, key, value);
export const getRecord = <T>(table: string, key: string) => kv.hget<T>(table, key);
export const claimRecord = (table: string, key: string, value: unknown) => kv.hsetnx(table, key, value);
export const deleteRecord = (table: string, key: string) => kv.hdel(table, key);

/**
 * Les agents inscrits par la plateforme : quel slug correspond a quel token.
 * La chaine reste la source de verite pour tout le reste (proprietaire,
 * carte, statut) -- cette liste dit seulement qui fait partie du marche.
 */
export type Listing = { agent: string; tokenId: string; tokenAddress: string; skills: string[]; createdAt: string };
export const putListing = (l: Listing) => kv.hset("listings", l.agent, l);
export const listings = async () => Object.values(await kv.hall<Listing>("listings"));

/**
 * Les cartes hebergees, AUX OCTETS PRES : leur sha256 est epingle on-chain.
 * Enveloppees dans un objet, parce qu'une chaine JSON nue serait decodee une
 * fois de trop au retour (Upstash deserialise de lui-meme).
 */
export const putCard = (slug: string, raw: string) => kv.hset("cards", slug, { raw });
export const getCard = async (slug: string) => (await kv.hget<{ raw: string }>("cards", slug))?.raw ?? null;

export type Db = {
  commitments: Commitment[];
  sealed: SealedSignal[];
  resolutions: Resolution[];
  refusals: Refusal[];
};

/** Une photo de l'ensemble, pour les pages qui affichent tout. */
export async function snapshot(): Promise<Db> {
  const [c, sealed, resolutions, refusals] = await Promise.all([
    kv.list<Commitment>("commitments"),
    kv.hall<SealedSignal>("sealed"),
    kv.hall<Resolution>("resolutions"),
    kv.list<Refusal>("refusals"),
  ]);
  return {
    commitments: c,
    sealed: Object.values(sealed),
    resolutions: Object.values(resolutions),
    refusals,
  };
}
