import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BADGE_MODE } from "./mode";

/**
 * "Un humain verifie est derriere ce compte" -- sans jamais reveler QUI.
 *
 * Un point qu'il faut avoir en tete : sur Concordium, un compte NE PEUT PAS
 * exister sans identite. La question utile n'est donc pas "a-t-il une
 * identite ?" (toujours oui si le compte existe) mais :
 *
 *   1. quel Identity Provider l'a emise, et est-ce qu'on l'accepte ?
 *   2. la credential est-elle encore valide aujourd'hui ?
 *
 * Sur testnet l'IP 0 ne verifie aucune piece d'identite, donc le badge y
 * demontre la plomberie, pas l'economie. Sur mainnet, ou les IP font un vrai
 * KYC, le meme controle devient la contrainte "un humain, une identite".
 */

export type BadgeResult =
  | { status: "verified"; ipIdentity: number; validTo?: string }
  | { status: "unverified"; reason: string }
  /** On ne sait pas. A ne JAMAIS presenter comme un refus. */
  | { status: "unknown"; reason: string };

/** Index des Identity Providers acceptes. Testnet : 0 = Concordium testnet IP. */
const ACCEPTED_IDPS = (process.env.ACCEPTED_IDPS ?? "0")
  .split(",")
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isInteger(n));

const NODE_HOST = process.env.CCD_GRPC_HOST ?? "https://grpc.testnet.concordium.com";
const NODE_PORT = Number(process.env.CCD_GRPC_PORT ?? 20000);

/** "202711" -> expire fin novembre 2027. Compare au mois courant. */
function stillValid(validTo?: string): boolean {
  if (!validTo || !/^\d{6}$/.test(validTo)) return true; // format inattendu : on ne penalise pas
  const now = new Date();
  const current = now.getUTCFullYear() * 100 + (now.getUTCMonth() + 1);
  return Number(validTo) >= current;
}

/** Les comptes de demo, pour que le cas negatif du scenario reste jouable. */
function demoOverlay(account: string): BadgeResult | null {
  if (BADGE_MODE !== "mock") return null;
  try {
    const fixture = join(process.cwd(), ".data", "badges.mock.json");
    const badged = JSON.parse(readFileSync(fixture, "utf8")) as string[];
    if (badged.includes(account)) return { status: "verified", ipIdentity: -1 };
    // Les comptes de demo non badges sont des placeholders qui n'existent pas
    // on-chain : on les refuse explicitement plutot que d'interroger le noeud
    // pour rien.
    if (account.startsWith("3FASTALPHA") || account.startsWith("3ORACLE")) {
      return { status: "unverified", reason: "demo account with no identity" };
    }
  } catch {
    /* pas de fixture : on passe a la vraie lecture */
  }
  return null;
}

/** La vraie lecture : le compte, ses credentials, son Identity Provider. */
async function fromChain(account: string): Promise<BadgeResult> {
  const { ConcordiumGRPCWebClient, AccountAddress } = await import("@concordium/web-sdk");

  let address;
  try {
    address = AccountAddress.fromBase58(account);
  } catch {
    return { status: "unverified", reason: "not a valid Concordium address" };
  }

  let info;
  try {
    const client = new ConcordiumGRPCWebClient(NODE_HOST, NODE_PORT, { timeout: 15000 });
    info = await client.getAccountInfo(address);
  } catch (err) {
    // Le noeud met NOT_FOUND dans `code`, et encode son message en URL.
    const code = (err as { code?: string }).code;
    const message = decodeURIComponent(err instanceof Error ? err.message : String(err));
    // Un compte absent est un vrai refus. Un noeud injoignable ne l'est pas.
    if (code === "NOT_FOUND" || /not found|missing/i.test(message)) {
      return { status: "unverified", reason: "no such account on this network" };
    }
    return { status: "unknown", reason: `could not reach a Concordium node (${message.slice(0, 80)})` };
  }

  const credentials = Object.values(info.accountCredentials ?? {});
  if (!credentials.length) {
    return { status: "unverified", reason: "account holds no credential" };
  }

  // Les deux formes de credential (initiale et normale) portent toutes deux
  // ipIdentity et policy, donc un acces direct suffit.
  for (const credential of credentials) {
    const contents = credential?.value?.contents;
    if (!contents) continue;
    const ipIdentity = Number(contents.ipIdentity);
    const validTo = contents.policy?.validTo;
    if (!ACCEPTED_IDPS.includes(ipIdentity)) continue;
    if (!stillValid(validTo)) continue;
    return { status: "verified", ipIdentity, validTo };
  }

  const issuers = credentials
    .map((c) => c?.value?.contents?.ipIdentity)
    .filter((n) => n !== undefined)
    .join(", ");
  return {
    status: "unverified",
    reason: `issued by identity provider ${issuers}, which this market does not accept`,
  };
}

export async function checkBadge(account: string): Promise<BadgeResult> {
  return demoOverlay(account) ?? (await fromChain(account));
}

/** Forme booleenne, pour l'acheteur qui n'a qu'une decision a prendre. */
export async function hasVerifiedBadge(ownerAccount: string): Promise<boolean> {
  return (await checkBadge(ownerAccount)).status === "verified";
}
