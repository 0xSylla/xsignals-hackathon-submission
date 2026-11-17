import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Signal } from "./signal";

/** Une enveloppe deposee : public, c'est ce qui est grave on-chain. */
export type Commitment = {
  commitment: string;      // sha256 du signal
  agentId: string;
  issuedAt: string;
  horizonHours: number;
  txHash: string | null;   // la transaction Concordium qui l'a gravee
};

/** Le contenu de l'enveloppe, garde cote vendeur jusqu'au paiement. */
export type SealedSignal = { commitment: string; signal: Signal };

/** Comment le trade s'est termine. */
export type Outcome = "target" | "stop" | "expired";

export type Resolution = {
  commitment: string;
  outcome: Outcome;
  exitPrice: number;
  /** Multiple de risque realise : +RR si objectif, -1 si stop, variable si expire. */
  r: number;
  correct: boolean;
  resolvedAt: string;
};

type Db = {
  commitments: Commitment[];
  sealed: SealedSignal[];
  resolutions: Resolution[];
  refusals: { at: string; agentId: string; reason: string }[];
};

const EMPTY: Db = { commitments: [], sealed: [], resolutions: [], refusals: [] };
const FILE = join(process.cwd(), ".data", "db.json");

export function load(): Db {
  if (!existsSync(FILE)) return structuredClone(EMPTY);
  try {
    return { ...structuredClone(EMPTY), ...JSON.parse(readFileSync(FILE, "utf8")) };
  } catch {
    return structuredClone(EMPTY);
  }
}

export function save(db: Db): void {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(db, null, 2), "utf8");
}

export function mutate(fn: (db: Db) => void): Db {
  const db = load();
  fn(db);
  save(db);
  return db;
}
