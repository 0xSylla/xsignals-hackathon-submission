import { createHash, randomBytes } from "node:crypto";

/** Le produit vendu. C'est ca qui est mis dans l'enveloppe scellee. */
export type Signal = {
  agentId: string;              // token_id du NFT de l'agent dans le registre
  asset: "ETH";
  direction: "LONG" | "SHORT";
  entry: number;                // prix d'entree
  stopLoss: number;             // sortie si on a tort -- definit l'unite de risque
  takeProfit: number;           // objectif
  confidence: number;           // 0..1
  /**
   * Ancien modele a echeance fixe. Ignore desormais : un trade se termine a son
   * stop ou a son objectif. Toujours accepte (il est dans l'empreinte des
   * signaux deja scelles, et des emetteurs d'avant ce changement l'envoient).
   */
  horizonHours?: number;
  issuedAt: string;             // ISO 8601, UTC
  nonce: string;                // hex aleatoire -- voir la note ci-dessous
};

/**
 * L'unite de risque. C'est la seule definition de R qui ait cours chez les
 * traders : la somme qu'on perd si le stop est touche.
 */
export function riskUnit(s: Pick<Signal, "entry" | "stopLoss">): number {
  return Math.abs(s.entry - s.stopLoss);
}

/** Le rapport gain/risque ANNONCE. Un vendeur ne peut plus le maquiller : il est scelle. */
export function plannedRR(s: Pick<Signal, "entry" | "stopLoss" | "takeProfit">): number {
  const risk = riskUnit(s);
  return risk === 0 ? 0 : Math.abs(s.takeProfit - s.entry) / risk;
}

/**
 * Pourquoi le nonce est obligatoire :
 * sans lui, le signal n'a qu'une poignee de valeurs possibles (LONG/SHORT x
 * quelques niveaux de confiance). N'importe qui pourrait tester toutes les
 * combinaisons jusqu'a retrouver l'empreinte, et obtenir le produit sans payer.
 * Le nonce rend l'enveloppe impossible a devenir par force brute.
 */
export function newNonce(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Serialisation canonique : les cles sont triees, donc deux machines
 * calculent exactement les memes octets, donc exactement la meme empreinte.
 * Sans ca, l'acheteur et le vendeur obtiendraient des hash differents.
 */
export function canonicalize(signal: Signal): string {
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(signal).sort()) {
    ordered[key] = (signal as Record<string, unknown>)[key];
  }
  return JSON.stringify(ordered);
}

/** L'enveloppe scellee : l'empreinte publiee on-chain a l'emission. */
export function seal(signal: Signal): string {
  return createHash("sha256").update(canonicalize(signal), "utf8").digest("hex");
}

/**
 * Le controle du sceau, fait par l'acheteur apres paiement.
 * Il prouve que le vendeur ne vient pas d'inventer ce signal apres coup :
 * l'empreinte etait deja gravee, horodatee, avant que le marche bouge.
 */
export function verifySeal(signal: Signal, committedHash: string): boolean {
  const recomputed = seal(signal);
  // comparaison en temps constant inutile ici (donnee publique), on reste simple
  return recomputed.toLowerCase() === committedHash.toLowerCase();
}
