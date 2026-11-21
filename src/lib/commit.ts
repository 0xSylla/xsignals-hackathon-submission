import { COMMIT_MODE } from "./mode";

/**
 * Depose l'enveloppe scellee on-chain, et renvoie le hash de transaction.
 *
 * CHOIX TECHNIQUE : pas de smart contract. Une transaction RegisterData suffit
 * -- horodatee par le consensus, immuable, visible sur l'explorateur. C'est
 * tout ce dont un engagement a besoin. Le compte de la plateforme paie : le
 * vendeur ne detient aucun CCD.
 */
export async function commitOnChain(commitment: string): Promise<string | null> {
  if (COMMIT_MODE === "mock") return null; // en mock, l'enveloppe existe mais n'est pas gravee
  const { anchorCommitment } = await import("./chain");
  return anchorCommitment(commitment);
}

export function explorerUrl(txHash: string, network = process.env.CCD_NETWORK ?? "testnet"): string {
  return `https://ccdexplorer.io/${network}/transaction/${txHash}`;
}
