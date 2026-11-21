import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { x402Facilitator } from "@x402/core/facilitator";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import type {
  Network,
  PaymentPayload,
  PaymentRequired,
  PaymentRequirements,
  SettleResponse,
  SupportedResponse,
  VerifyResponse,
} from "@x402/core/types";
import {
  CONCORDIUM_MAINNET_CAIP2,
  CONCORDIUM_TESTNET_CAIP2,
  getConcordiumGrpcUrl,
  parseGrpcUrl,
  toConcordiumFacilitatorSigner,
} from "@x402/concordium";
import { ExactConcordiumScheme as FacilitatorScheme } from "@x402/concordium/exact/facilitator";
import { ExactConcordiumScheme as ServerScheme } from "@x402/concordium/exact/server";
import { PAYMENT_MODE } from "./mode";

/**
 * x402 v2, au standard : @x402/core + @x402/concordium.
 *
 * Avant, on parlait un dialecte maison (schema `concordium-ccd`, preuve dans
 * `x-payment`). Aucun client x402 existant ne pouvait nous payer. Depuis que le
 * paquet officiel supporte Concordium, on parle la meme langue que tout
 * l'ecosysteme :
 *
 *   1. GET /resource                 -> 402 + en-tete PAYMENT-REQUIRED
 *   2. l'acheteur signe un transfert SPONSORISE (il ne paie aucun frais)
 *   3. GET /resource + PAYMENT-SIGNATURE
 *   4. le facilitateur verifie, ajoute sa signature de sponsor, diffuse,
 *      attend la finalisation       -> 200 + en-tete PAYMENT-RESPONSE
 *
 * LE FACILITATEUR, C'EST NOUS. Il n'existe aucun facilitateur Concordium
 * public : chaque vendeur doit en heberger un. On le fait tourner dans le
 * meme processus, et c'est lui qui paie les frais de transaction des
 * acheteurs. D'ou une regle : son compte doit etre distinct de l'acheteur ET
 * du destinataire -- le paquet refuse un sponsor qui serait l'un des deux.
 *
 * Le mode mock garde EXACTEMENT le meme format sur le fil. Seul le
 * facilitateur est simule. Le jour ou on passe en chain, ni le client ni la
 * route ne changent d'une ligne.
 */

export type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse };

/** Le reseau, au format CAIP-2 que le standard attend. */
export const NETWORK: Network =
  (process.env.CCD_NETWORK ?? "testnet") === "mainnet"
    ? CONCORDIUM_MAINNET_CAIP2
    : CONCORDIUM_TESTNET_CAIP2;

/** "1.5" CCD -> "1500000" microCCD, sans passer par un flottant. */
export function ccdToMicro(ccd: string): string {
  const [whole, frac = ""] = ccd.trim().split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(frac) || frac.length > 6) {
    throw new Error(`montant CCD invalide : "${ccd}"`);
  }
  return (BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0") || "0")).toString();
}

export function microToCcd(micro: string): string {
  const n = BigInt(micro);
  const frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${n / 1_000_000n}.${frac}` : `${n / 1_000_000n}`;
}

/** Prix par defaut d'un agent qui n'en declare pas dans sa carte. */
export const DEFAULT_PRICE_CCD = process.env.PRICE_CCD ?? "1";
export const DEFAULT_MONTHLY_CCD = process.env.PRICE_MONTH_CCD ?? "20";

/** Ce qui est a payer, et a qui. Le destinataire change selon le modele de vente. */
export type Terms = { payTo: string; priceCcd: string };

// ---------------------------------------------------------------------------
// Les cles : lues depuis un export de wallet Concordium, jamais depuis le depot
// ---------------------------------------------------------------------------

type WalletExport = {
  value: {
    address: string;
    accountKeys: { keys: Record<string, { keys: Record<string, { signKey: string }> }> };
  };
};

/**
 * Adresse + cle de signature d'un compte simple (une credential, une cle).
 * C'est le cas de tous les comptes crees depuis le wallet. Un compte
 * multi-signature n'a rien a faire comme facilitateur : on le refuse.
 */
export function readWalletExport(path: string): { address: string; signKey: string } {
  return parseWalletExport(readFileSync(path, "utf8"), path);
}

function parseWalletExport(json: string, label: string): { address: string; signKey: string } {
  const parsed = JSON.parse(json) as WalletExport;
  const creds = Object.values(parsed.value.accountKeys.keys);
  const keys = creds.flatMap((c) => Object.values(c.keys));
  if (keys.length !== 1) {
    throw new Error(`${label} : compte a ${keys.length} cles, une seule attendue`);
  }
  return { address: parsed.value.address, signKey: keys[0].signKey };
}

/**
 * Un export de wallet pris dans l'environnement : `<NAME>_KEY_JSON` (contenu,
 * brut ou en base64 -- c'est la forme Vercel, ou il n'y a pas de fichier),
 * sinon `<NAME>_KEY_FILE` (chemin, en local).
 */
function walletFromEnv(name: string): { address: string; signKey: string } | null {
  const inline = process.env[`${name}_KEY_JSON`] ?? "";
  if (inline) {
    const json = inline.trim().startsWith("{") ? inline : Buffer.from(inline, "base64").toString("utf8");
    return parseWalletExport(json, `${name}_KEY_JSON`);
  }
  const file = process.env[`${name}_KEY_FILE`] ?? "";
  return file ? readWalletExport(file) : null;
}

// ---------------------------------------------------------------------------
// Le facilitateur
// ---------------------------------------------------------------------------

/**
 * En mock, le facilitateur ne touche pas a la chaine. Il controle tout de meme
 * que le paiement correspond aux conditions, pour que le mock echoue la ou le
 * vrai echouerait.
 */
const MOCK_FEE_PAYER = "mock-facilitator";

const mockFacilitator: FacilitatorClient = {
  async getSupported(): Promise<SupportedResponse> {
    return {
      kinds: [{ x402Version: 2, scheme: "exact", network: NETWORK, extra: { feePayer: MOCK_FEE_PAYER } }],
      extensions: [],
      signers: { [NETWORK]: [MOCK_FEE_PAYER] },
    };
  },
  async verify(payload: PaymentPayload, req: PaymentRequirements): Promise<VerifyResponse> {
    const p = payload.payload as { mock?: boolean; sender?: string; amount?: string; payTo?: string };
    if (!p.mock) return { isValid: false, invalidReason: "mock_facilitator_expects_mock_payload" };
    if (!req.payTo) return { isValid: false, invalidReason: "empty_recipient" };
    if (p.amount !== req.amount) return { isValid: false, invalidReason: "amount_mismatch" };
    if (p.payTo !== req.payTo) return { isValid: false, invalidReason: "recipient_mismatch" };
    return { isValid: true, payer: p.sender };
  },
  async settle(payload: PaymentPayload, req: PaymentRequirements): Promise<SettleResponse> {
    const v = await this.verify(payload, req);
    if (!v.isValid) {
      return { success: false, errorReason: v.invalidReason, transaction: "", network: req.network };
    }
    return {
      success: true,
      payer: v.payer,
      transaction: `mock:${randomBytes(8).toString("hex")}`,
      network: req.network,
      amount: req.amount,
    };
  },
};

function chainFacilitator(): FacilitatorClient {
  const wallet = walletFromEnv("CCD_FACILITATOR");
  if (!wallet) {
    throw new Error(
      "CCD_FACILITATOR_KEY_JSON / _FILE absent : le facilitateur a besoin de son propre compte " +
        "(distinct de l'acheteur et du destinataire) pour sponsoriser les paiements",
    );
  }
  const { address, signKey } = wallet;
  // Le sponsor ne peut etre ni l'expediteur ni le destinataire d'un paiement.
  // Les abonnements sont payes a la plateforme : elle ne peut donc pas sponsoriser.
  if (walletFromEnv("CCD_PLATFORM")?.address === address) {
    throw new Error("le facilitateur et la plateforme partagent un compte : le sponsor ne peut pas etre le destinataire");
  }
  const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(NETWORK));
  const signer = toConcordiumFacilitatorSigner(address, signKey, { host, port, useTls: true });
  const facilitator = new x402Facilitator().register(NETWORK, new FacilitatorScheme({ signer }));

  // Le facilitateur tourne dans notre processus, sans HTTP entre les deux.
  // Son getSupported() est synchrone, l'interface client l'attend asynchrone.
  return {
    getSupported: async () => facilitator.getSupported() as SupportedResponse,
    verify: (payload, req) => facilitator.verify(payload, req),
    settle: (payload, req) => facilitator.settle(payload, req),
  };
}

// ---------------------------------------------------------------------------
// Le serveur de ressources
// ---------------------------------------------------------------------------

let serverPromise: Promise<x402ResourceServer> | null = null;

/** Initialise une fois : la lecture de /supported donne l'adresse du sponsor. */
export function resourceServer(): Promise<x402ResourceServer> {
  serverPromise ??= (async () => {
    const facilitator = PAYMENT_MODE === "mock" ? mockFacilitator : chainFacilitator();
    const server = new x402ResourceServer(facilitator).register(NETWORK, new ServerScheme());
    await server.initialize();
    return server;
  })().catch((err) => {
    serverPromise = null; // on retentera au prochain appel plutot que de rester bloque
    throw err;
  });
  return serverPromise;
}

/** Les conditions de paiement, enrichies de l'adresse du sponsor. */
export async function requirementsFor(terms: Terms): Promise<PaymentRequirements[]> {
  const server = await resourceServer();
  return server.buildPaymentRequirements({
    scheme: "exact",
    network: NETWORK,
    payTo: terms.payTo,
    price: { amount: ccdToMicro(terms.priceCcd), asset: "CCD" },
    maxTimeoutSeconds: 120,
  });
}

export async function paymentRequired(
  url: string,
  description: string,
  terms: Terms,
  error?: string,
): Promise<PaymentRequired> {
  const server = await resourceServer();
  return server.createPaymentRequiredResponse(
    await requirementsFor(terms),
    { url, description, mimeType: "application/json" },
    error,
  );
}

/**
 * Verifie PUIS regle, avant de livrer.
 *
 * L'ordre compte : un signal ne se reprend pas une fois lu. Livrer d'abord et
 * regler ensuite, c'est laisser l'acheteur repartir avec le contenu si le
 * reglement echoue.
 */
export async function verifyAndSettle(
  payload: PaymentPayload,
  terms: Terms,
): Promise<{ ok: true; settlement: SettleResponse } | { ok: false; reason: string }> {
  const server = await resourceServer();
  const match = server.findMatchingRequirements(await requirementsFor(terms), payload);
  if (!match) return { ok: false, reason: "payment does not match the current terms" };

  const verified = await server.verifyPayment(payload, match);
  if (!verified.isValid) {
    return { ok: false, reason: verified.invalidMessage ?? verified.invalidReason ?? "invalid payment" };
  }
  const settlement = await server.settlePayment(payload, match);
  if (!settlement.success) {
    return { ok: false, reason: settlement.errorMessage ?? settlement.errorReason ?? "settlement failed" };
  }
  return { ok: true, settlement };
}

// ---------------------------------------------------------------------------
// Paiement direct depuis un wallet navigateur (humains)
// ---------------------------------------------------------------------------

/**
 * Pourquoi un second chemin : le wallet navigateur de Concordium sait signer
 * une transaction sponsorisee, mais dans l'ordre inverse de x402 -- il attend
 * une transaction DEJA signee par le sponsor, puis la signe et la diffuse
 * lui-meme. Le flux x402 fait signer l'acheteur d'abord et diffuser le
 * facilitateur ensuite.
 *
 * En attendant de brancher ce flux-la, un humain paie par un transfert simple
 * portant un defi en memo. C'est le defi qui lie le paiement a CET achat : sans
 * lui, une seule transaction pourrait etre rejouee pour mille appels.
 */

export type DirectTerms = {
  scheme: "concordium-transfer-with-memo";
  network: Network;
  amount: string; // en CCD, pour l'affichage et le wallet
  payTo: string;
  nonce: string;
  expiresAt: string;
};

export type DirectProof = { nonce: string; txHash: string };

const SECRET = process.env.X402_SECRET ?? "dev-secret-change-me";
const WINDOW_MS = 120_000;

/** Deduit du secret et de la fenetre : le serveur n'a rien a stocker. */
function nonceFor(resource: string, windowIndex: number): string {
  return createHmac("sha256", SECRET).update(`${resource}|${windowIndex}`).digest("hex").slice(0, 32);
}

export function directTerms(resource: string, terms: Terms): DirectTerms {
  const w = Math.floor(Date.now() / WINDOW_MS);
  return {
    scheme: "concordium-transfer-with-memo",
    network: NETWORK,
    amount: terms.priceCcd,
    payTo: terms.payTo,
    nonce: nonceFor(resource, w),
    expiresAt: new Date((w + 1) * WINDOW_MS).toISOString(),
  };
}

function nonceIsValid(resource: string, nonce: string): boolean {
  const w = Math.floor(Date.now() / WINDOW_MS);
  return [w, w - 1].some((i) => {
    const expected = Buffer.from(nonceFor(resource, i));
    const got = Buffer.from(nonce);
    return expected.length === got.length && timingSafeEqual(expected, got);
  });
}

export function encodeDirectProof(proof: DirectProof): string {
  return Buffer.from(JSON.stringify(proof), "utf8").toString("base64");
}

export function decodeDirectProof(header: string | null): DirectProof | null {
  if (!header) return null;
  try {
    const parsed = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    if (typeof parsed?.nonce === "string" && typeof parsed?.txHash === "string") return parsed;
  } catch {
    /* preuve illisible */
  }
  return null;
}

/** Tous les montants CCD (en microCCD) presents dans un resume de transaction. */
function microAmountsIn(node: unknown): bigint[] {
  if (node === null || typeof node !== "object") return [];
  const out: bigint[] = [];
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    // `cost` est le montant des frais, pas du paiement : avec un prix tres bas,
    // les frais seuls pourraient sinon passer pour un paiement suffisant.
    if (k === "cost") continue;
    if (k === "microCcdAmount" && (typeof v === "bigint" || typeof v === "string" || typeof v === "number")) {
      out.push(BigInt(v));
    } else {
      out.push(...microAmountsIn(v));
    }
  }
  return out;
}

/** La transaction doit etre finalisee, payer le bon compte, du bon montant, et porter le defi. */
export async function verifyDirectPayment(
  resource: string,
  proof: DirectProof,
  terms: Terms,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!nonceIsValid(resource, proof.nonce)) {
    return { ok: false, reason: "unknown or expired challenge" };
  }

  if (PAYMENT_MODE === "mock") {
    return proof.txHash.startsWith("mock:")
      ? { ok: true }
      : { ok: false, reason: "in mock mode, txHash must start with 'mock:'" };
  }

  try {
    const { ConcordiumGRPCWebClient, TransactionHash } = await import("@concordium/web-sdk");
    const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(NETWORK));
    const client = new ConcordiumGRPCWebClient(`https://${host}`, port, { timeout: 15000 });

    // received -> committed -> finalized. Livrer sur un paiement non finalise,
    // c'est accepter qu'il puisse encore etre annule.
    let status;
    try {
      await client.waitForTransactionFinalization(TransactionHash.fromHexString(proof.txHash), 30_000);
      status = await client.getBlockItemStatus(TransactionHash.fromHexString(proof.txHash));
    } catch {
      return { ok: false, reason: "payment not finalized within 30s, try again in a moment" };
    }
    if (status.status !== "finalized") {
      return { ok: false, reason: `transaction is ${status.status}, not finalized yet` };
    }

    // Les montants sont des BigInt, que JSON.stringify refuse : on les passe en texte.
    const flat = JSON.stringify(status.outcome.summary, (_k, v) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    if (!flat.includes(terms.payTo)) return { ok: false, reason: "paid to the wrong account" };

    // Le montant. L'ancienne version ne le controlait pas : un transfert de
    // 0.000001 CCD portant le bon memo suffisait a obtenir le signal.
    const paid = microAmountsIn(status.outcome.summary);
    if (!paid.some((m) => m >= BigInt(ccdToMicro(terms.priceCcd)))) {
      return { ok: false, reason: `amount below the price of ${terms.priceCcd} CCD` };
    }

    // Le memo voyage en octets bruts : selon le SDK on voit le texte ou son
    // hexadecimal. Ne chercher qu'une forme rejetterait des paiements valides.
    const asHex = Buffer.from(proof.nonce, "utf8").toString("hex");
    if (!flat.includes(proof.nonce) && !flat.toLowerCase().includes(asHex)) {
      return { ok: false, reason: "the payment memo does not carry this challenge" };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: `could not read the payment: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
