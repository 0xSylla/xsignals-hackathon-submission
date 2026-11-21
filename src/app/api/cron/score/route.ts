import { NextResponse } from "next/server";
import { settleDuePayouts } from "@/lib/sales";
import { resolveDue } from "@/lib/score";

/**
 * L'arbitre, declenche par Vercel Cron.
 *
 * Plan Hobby : une seule execution par jour, a une heure pres. C'est assez
 * pour des horizons de 4 h a condition de l'annoncer -- ce que fait la page
 * du marche ("Settled once a day"). Promettre du temps reel avec un cron
 * quotidien serait le seul vrai probleme.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  // Vercel signe ses appels de cron. Sans ce controle, n'importe qui peut
  // declencher la resolution depuis l'exterieur.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  try {
    const fresh = await resolveDue();
    // Les reversements qu'une panne aurait laisses en souffrance. Sans risque de
    // double paiement : chaque tentative est verifiee on-chain avant tout renvoi.
    const payoutsRetried = await settleDuePayouts();
    return NextResponse.json({
      settled: fresh.length,
      at: new Date().toISOString(),
      commitments: fresh.map((r) => ({ commitment: r.commitment.slice(0, 16), correct: r.correct })),
      payouts: payoutsRetried.map((p) => ({ id: p.id, status: p.status, txHash: p.txHash, lastError: p.lastError })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "resolution failed" },
      { status: 500 },
    );
  }
}
