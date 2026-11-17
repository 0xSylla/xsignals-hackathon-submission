import { COMMIT_MODE, notImplementedOnChain } from "./mode";

/**
 * Depose l'enveloppe scellee on-chain, et renvoie le hash de transaction.
 *
 * CHOIX TECHNIQUE IMPORTANT : on n'ecrit PAS de smart contract.
 * Les contrats Concordium s'ecrivent en Rust, pas en Solidity -- apprendre Rust
 * pendant un hackathon de 3 semaines, c'est comme ca qu'on ne rend rien.
 * Une transaction avec memo suffit : elle est horodatee par le consensus,
 * immuable, et visible sur CCDExplorer. C'est tout ce dont on a besoin.
 *
 * TODO [chain] :
 *   1. Confirmer la taille max du memo dans les docs (un sha256 hex = 64 octets).
 *   2. Envoyer un transfer-with-memo depuis CCD_OWNER_ACCOUNT vers lui-meme,
 *      memo = l'empreinte. Montant minimal.
 *   3. Renvoyer le hash de transaction pour le lien CCDExplorer.
 */
export async function commitOnChain(commitment: string): Promise<string | null> {
  if (COMMIT_MODE === "mock") {
    return null; // en mock, l'enveloppe existe mais n'est pas gravee
  }
  notImplementedOnChain("commitOnChain (transfer-with-memo)");
}

export function explorerUrl(txHash: string, network = process.env.CCD_NETWORK ?? "testnet"): string {
  return `https://ccdexplorer.io/${network}/transaction/${txHash}`;
}
