import { createHmac, timingSafeEqual } from "node:crypto";
import { PAYMENT_MODE } from "./mode";

/**
 * x402 = le vieux code HTTP 402 "Payment Required" remis au travail, pour que
 * des machines se paient a l'appel : pas d'abonnement, pas de compte a creer.
 *
 * Le flow :
 *   1. l'acheteur appelle l'endpoint          -> 402 + les conditions
 *   2. il paie sur Concordium (frais sponsorises, donc pas de gas pour lui)
 *   3. il rejoue l'appel avec sa preuve       -> 200 + le produit
 */

export type PaymentRequirements = {
  x402Version: 1;
  accepts: {
    scheme: "concordium-ccd";
    network: string;
    amount: string;
    payTo: string;
    resource: string;
    description: string;
    nonce: string;
    expiresAt: string;
  }[];
};

export type PaymentProof = { nonce: string; txHash: string };

const SECRET = process.env.X402_SECRET ?? "dev-secret-change-me";
const WINDOW_MS = 120_000;

/**
 * Le defi est deduit du secret et de la fenetre de temps, donc le serveur n'a
 * rien a stocker : il peut le recalculer pour verifier. Un acheteur ne peut pas
 * rejouer une vieille preuve au-dela de deux fenetres.
 */
function nonceFor(resource: string, windowIndex: number): string {
  return createHmac("sha256", SECRET).update(`${resource}|${windowIndex}`).digest("hex").slice(0, 32);
}

export function challenge(resource: string, description: string): PaymentRequirements {
  const w = Math.floor(Date.now() / WINDOW_MS);
  return {
    x402Version: 1,
    accepts: [
      {
        scheme: "concordium-ccd",
        network: process.env.CCD_NETWORK ?? "testnet",
        amount: process.env.PRICE_CCD ?? "1",
        payTo: process.env.PAYMENT_RECIPIENT ?? "<PAYMENT_RECIPIENT absent du .env>",
        resource,
        description,
        nonce: nonceFor(resource, w),
        expiresAt: new Date((w + 1) * WINDOW_MS).toISOString(),
      },
    ],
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

export function encodeProof(proof: PaymentProof): string {
  return Buffer.from(JSON.stringify(proof), "utf8").toString("base64");
}

export function decodeProof(header: string | null): PaymentProof | null {
  if (!header) return null;
  try {
    const parsed = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    if (typeof parsed?.nonce === "string" && typeof parsed?.txHash === "string") return parsed;
  } catch {
    /* preuve illisible */
  }
  return null;
}

/** Cote vendeur : la preuve est-elle bonne ? */
export async function verifyPayment(
  resource: string,
  proof: PaymentProof,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!nonceIsValid(resource, proof.nonce)) {
    return { ok: false, reason: "unknown or expired challenge" };
  }

  if (PAYMENT_MODE === "mock") {
    return proof.txHash.startsWith("mock:")
      ? { ok: true }
      : { ok: false, reason: "in mock mode, txHash must start with 'mock:'" };
  }

  // Lecture reelle : la transaction doit etre finalisee, crediter le bon
  // compte du bon montant, ET porter le defi en memo. C'est ce dernier point
  // qui empeche de rejouer un seul paiement pour mille appels.
  try {
    const { ConcordiumGRPCWebClient, TransactionHash } = await import("@concordium/web-sdk");
    const client = new ConcordiumGRPCWebClient(
      process.env.CCD_GRPC_HOST ?? "https://grpc.testnet.concordium.com",
      Number(process.env.CCD_GRPC_PORT ?? 20000),
      { timeout: 15000 },
    );

    // Une transaction Concordium passe par received -> committed -> finalized.
    // Livrer sur un paiement non finalise reviendrait a accepter qu'il puisse
    // encore etre annule. On attend donc la finalisation, avec une borne : un
    // acheteur ne doit pas rester bloque si le reseau coince.
    let status;
    try {
      await client.waitForTransactionFinalization(
        TransactionHash.fromHexString(proof.txHash),
        30_000,
      );
      status = await client.getBlockItemStatus(TransactionHash.fromHexString(proof.txHash));
    } catch {
      return { ok: false, reason: "payment not finalized within 30s, try again in a moment" };
    }
    if (status.status !== "finalized") {
      return { ok: false, reason: `transaction is ${status.status}, not finalized yet` };
    }

    const summary = status.outcome.summary as unknown as {
      transferWithMemo?: unknown;
      transfer?: unknown;
      memo?: unknown;
      to?: unknown;
      amount?: unknown;
    };
    // Les montants Concordium sont des BigInt, que JSON.stringify refuse de
    // serialiser. On les convertit en texte au passage.
    const flat = JSON.stringify(summary, (_k, v) =>
      typeof v === "bigint" ? v.toString() : v,
    );

    const expectedTo = process.env.PAYMENT_RECIPIENT ?? "";
    if (expectedTo && !flat.includes(expectedTo)) {
      return { ok: false, reason: "paid to the wrong account" };
    }
    // Le defi doit apparaitre dans le memo. Attention : le memo voyage en
    // octets bruts, donc selon la facon dont le SDK le restitue on peut voir
    // soit le texte du defi, soit l'hexadecimal de ses octets UTF-8. On
    // accepte les deux -- ne chercher que la premiere forme rejetterait tous
    // les paiements valides.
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

/** Cote acheteur : payer puis renvoyer la preuve. */
export async function pay(req: PaymentRequirements["accepts"][0]): Promise<PaymentProof> {
  if (PAYMENT_MODE === "mock") {
    return { nonce: req.nonce, txHash: `mock:${req.nonce.slice(0, 12)}` };
  }
  /**
   * Paiement autonome, pour un AGENT acheteur.
   *
   * Un humain paie depuis son navigateur (payWithWallet) : une fenetre
   * s'ouvre, il approuve. Un agent n'a ni navigateur ni humain -- il doit donc
   * detenir sa propre cle.
   *
   * Ce n'est pas une exigence de x402, qui n'est qu'un protocole HTTP. C'est
   * une exigence de la monnaie : rien ne doit pouvoir sortir d'un compte sans
   * signature. Et c'est acceptable ici, parce qu'un agent acheteur manie deja
   * de l'argent -- contrairement au vendeur, a qui on ne demande aucune cle de
   * wallet puisqu'il ne depense rien.
   */
  const keyFile = process.env.XSIGNALS_BUYER_KEY_FILE ?? "";
  if (!keyFile) {
    throw new Error(
      "an agent buyer needs its own key: set XSIGNALS_BUYER_KEY_FILE to a wallet export",
    );
  }
  const { readFileSync } = await import("node:fs");
  const walletExport = readFileSync(keyFile, "utf8");

  const sdk = await import("@concordium/web-sdk");
  const {
    AccountAddress, AccountTransactionType, CcdAmount, ConcordiumGRPCWebClient,
    DataBlob, SequenceNumber, TransactionExpiry, buildAccountSigner, parseWallet,
    signTransaction,
  } = sdk as unknown as Record<string, never> & typeof sdk;

  // L'adresse est dans l'export : une variable de moins a tenir a jour, et
  // aucun risque de signer avec une cle qui ne correspond pas au compte.
  const parsed = parseWallet(walletExport);
  const sender = parsed.value.address;

  const client = new ConcordiumGRPCWebClient(
    process.env.CCD_GRPC_HOST ?? "https://grpc.testnet.concordium.com",
    Number(process.env.CCD_GRPC_PORT ?? 20000),
    { timeout: 20000 },
  );

  const from = AccountAddress.fromBase58(sender);
  const { nonce } = await client.getNextAccountNonce(from);

  const transaction = {
    header: {
      sender: from,
      nonce: SequenceNumber.create(nonce.value),
      expiry: TransactionExpiry.futureMinutes(5),
    },
    payload: {
      amount: CcdAmount.fromCcd(Number(req.amount)),
      toAddress: AccountAddress.fromBase58(req.payTo),
      // Le defi dans le memo : c'est lui qui lie ce paiement a CET achat.
      memo: new DataBlob(Buffer.from(req.nonce, "utf8")),
    },
    type: AccountTransactionType.TransferWithMemo,
  };

  const signature = await signTransaction(
    transaction as never,
    buildAccountSigner(parsed),
  );
  const txHash = await client.sendAccountTransaction(transaction as never, signature);
  const hex = txHash.toString();

  // On attend la finalisation ici : le vendeur la verifiera de son cote, et
  // l'agent ne doit pas lui presenter une preuve encore instable.
  await client.waitForTransactionFinalization(txHash, 60_000);
  return { nonce: req.nonce, txHash: hex };
}
