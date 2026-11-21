import { NextResponse } from "next/server";
import { plannedRR, riskUnit, seal } from "@/lib/signal";
import { snapshot } from "@/lib/store";
import { refreshTrades } from "@/lib/trades";

/**
 * Tout trade termine, en clair, pour tout le monde.
 *
 * C'est la moitie du mecanisme qui rend le bilan VERIFIABLE au lieu
 * d'AFFIRME. Tant que le contenu reste chez le vendeur, lui seul peut
 * calculer son taux de reussite, et on retombe sur "crois-moi".
 *
 * C'est le marche qui decide du moment : le contenu s'ouvre quand le prix
 * touche le stop ou l'objectif, scelles avant le mouvement. Publier ses
 * gagnants et garder ses perdants caches est donc impossible -- et un perdant
 * qu'on laisserait courir reste affiche comme ouvert, au prix du jour.
 *
 * Avec ca, n'importe qui peut refaire le calcul complet :
 *   1. reprendre le signal ci-dessous
 *   2. le hacher et comparer a `commitment`, grave avant le mouvement
 *   3. aller chercher les bougies publiques depuis issuedAt
 *   4. voir lequel du stop ou de l'objectif a ete touche en premier
 */
export const dynamic = "force-dynamic";

export async function GET() {
  await refreshTrades().catch(() => null);
  const db = await snapshot();

  const reveals = db.resolutions
    .slice()
    .sort((a, b) => b.resolvedAt.localeCompare(a.resolvedAt))
    .flatMap((r) => {
      const c = db.commitments.find((x) => x.commitment === r.commitment);
      const sealed = db.sealed.find((s) => s.commitment === r.commitment);
      if (!c || !sealed) return [];
      return [
        {
          commitment: c.commitment,
          agentId: c.agentId,
          issuedAt: c.issuedAt,
          closedAt: r.resolvedAt,
          txHash: c.txHash,
          execution: { orderType: c.orderType ?? "market", referencePrice: c.referencePrice ?? null },
          signal: sealed.signal,
          riskUnit: Number(riskUnit(sealed.signal).toFixed(4)),
          plannedRR: Number(plannedRR(sealed.signal).toFixed(2)),
          // Recalcule ici meme : si ca ne correspond pas, le vendeur a altere
          // son contenu apres l'avoir scelle.
          sealMatches: seal(sealed.signal) === c.commitment,
          resolution: { outcome: r.outcome, exitPrice: r.exitPrice, r: Number(r.r.toFixed(3)) },
        },
      ];
    });

  return NextResponse.json({
    count: reveals.length,
    note: "Every closed trade, in full. Recompute sha256 of each `signal`, compare it to `commitment`, then walk the public 1-minute candles from issuedAt: the first of stop or target decides (stop first when both fall in the same candle).",
    reveals,
  });
}
