export type Mode = "mock" | "chain";

/**
 * chain : the default, and what the live deployment runs. Real transactions on
 *         Concordium: x402 payments verified on-chain, seals written with
 *         RegisterData.
 * mock  : local development and offline tests only, without a funded account.
 *         Must be asked for explicitly (XSIGNALS_MODE=mock).
 *
 * The CIS-8004 registry and the identity badge are always read on-chain, in
 * every mode.
 *
 * Payments and seals each have their own switch, which falls back to
 * XSIGNALS_MODE when it is not set.
 */
export const MODE: Mode = process.env.XSIGNALS_MODE === "mock" ? "mock" : "chain";

function pick(name: string): Mode {
  const v = process.env[name];
  if (v === "chain") return "chain";
  if (v === "mock") return "mock";
  return MODE;
}

/** Paiement x402 et sa verification on-chain. */
export const PAYMENT_MODE: Mode = pick("XSIGNALS_PAYMENTS");

/** Gravure de l'empreinte. Demande la cle de la plateforme. */
export const COMMIT_MODE: Mode = pick("XSIGNALS_COMMIT");
