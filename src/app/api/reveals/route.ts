import { NextResponse } from "next/server";
import { plannedRR, riskUnit, seal } from "@/lib/signal";
import { load } from "@/lib/store";

/**
 * Tout ce qui est expire, en clair, pour tout le monde.
 *
 * C'est la moitie du mecanisme qui rend le bilan VERIFIABLE au lieu
 * d'AFFIRME. Tant que le contenu reste chez le vendeur, lui seul peut
 * calculer son taux de reussite, et on retombe sur "crois-moi".
 *
 * Le minuteur scelle dans l'enveloppe decide seul du moment : le vendeur a
 * choisi la duree avant de connaitre le resultat, et ne controle plus rien
 * ensuite. Publier ses gagnants et garder ses perdants scelles est donc
 * impossible.
 *
 * Avec ca, n'importe qui peut refaire le calcul complet :
 *   1. reprendre le signal ci-dessous
 *   2. le hacher et comparer a `commitment`, grave avant le mouvement
 *   3. aller chercher les bougies publiques entre issuedAt et expiresAt
 *   4. voir lequel du stop ou de l'objectif a ete touche en premier
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const db = load();
  const now = Date.now();

  const expired = db.commitments
    .map((c) => {
      const expiresAt = new Date(c.issuedAt).getTime() + c.horizonHours * 3_600_000;
      return { c, expiresAt };
    })
    .filter(({ expiresAt }) => expiresAt <= now)
    .sort((a, b) => b.expiresAt - a.expiresAt);

  const reveals = expired.flatMap(({ c, expiresAt }) => {
    const sealed = db.sealed.find((s) => s.commitment === c.commitment);
    if (!sealed) return [];
    const r = db.resolutions.find((x) => x.commitment === c.commitment);

    return [
      {
        commitment: c.commitment,
        agentId: c.agentId,
        issuedAt: c.issuedAt,
        expiresAt: new Date(expiresAt).toISOString(),
        txHash: c.txHash,
        signal: sealed.signal,
        riskUnit: Number(riskUnit(sealed.signal).toFixed(4)),
        plannedRR: Number(plannedRR(sealed.signal).toFixed(2)),
        // Recalcule ici meme : si ca ne correspond pas, le vendeur a altere
        // son contenu apres l'avoir scelle.
        sealMatches: seal(sealed.signal) === c.commitment,
        resolution: r
          ? { outcome: r.outcome, exitPrice: r.exitPrice, r: Number(r.r.toFixed(3)) }
          : null,
      },
    ];
  });

  return NextResponse.json({
    count: reveals.length,
    note: "Every prediction past its sealed expiry, in full. Recompute sha256 of each `signal`, compare it to `commitment`, then walk the public candles between issuedAt and expiresAt.",
    reveals,
  });
}
