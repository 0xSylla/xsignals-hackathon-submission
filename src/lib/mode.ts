export type Mode = "mock" | "chain";

/**
 * mock  : tout tourne en local, sans Concordium. Permet de developper et de
 *         filmer le flow complet des aujourd'hui.
 * chain : vraies lectures du registre CIS-8004, vrai badge, vrai paiement.
 *
 * UN INTERRUPTEUR PAR PIECE, et c'est important.
 *
 * Au debut il n'y en avait qu'un, global. Resultat : le controle d'identite
 * et le paiement etaient deja branches sur la chaine, mais inaccessibles --
 * parce que le flux commence par lire le registre, qui lui attend l'ouverture
 * de l'endpoint MCP. Une seule piece manquante tenait les trois autres en
 * otage, et rien de reel n'etait testable.
 *
 * Chaque morceau a donc son propre reglage, et retombe sur XSIGNALS_MODE s'il
 * n'est pas precise.
 */
export const MODE: Mode = process.env.XSIGNALS_MODE === "chain" ? "chain" : "mock";

function pick(name: string): Mode {
  const v = process.env[name];
  if (v === "chain") return "chain";
  if (v === "mock") return "mock";
  return MODE;
}

/** Lecture du registre CIS-8004. Bloque tant que l'endpoint MCP n'est pas ouvert. */
export const REGISTRY_MODE: Mode = pick("XSIGNALS_REGISTRY");

/** Badge "humain verifie". Deja fonctionnel sur la chaine. */
export const BADGE_MODE: Mode = pick("XSIGNALS_BADGE");

/** Paiement x402 et sa verification on-chain. */
export const PAYMENT_MODE: Mode = pick("XSIGNALS_PAYMENTS");

/** Gravure de l'empreinte. Demande la cle de la plateforme. */
export const COMMIT_MODE: Mode = pick("XSIGNALS_COMMIT");

export function notImplementedOnChain(what: string): never {
  throw new Error(
    `[chain] ${what} n'est pas encore branche sur Concordium.\n` +
      `  -> voir le TODO dans le fichier correspondant.\n` +
      `  -> en attendant : XSIGNALS_MODE=mock`,
  );
}
