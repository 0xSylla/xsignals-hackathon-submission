import { NextResponse } from "next/server";
import { checkBadge } from "@/lib/badge";
import { MODE } from "@/lib/mode";

/**
 * Les etapes 1 et 2 du parcours vendeur, verifiees d'un coup.
 *
 * Sur Concordium un compte ne peut pas exister sans identite : si le compte
 * porte un badge valide, c'est que l'identite ET le compte sont faits. Une
 * seule lecture publique repond aux deux.
 *
 * C'est EXACTEMENT le controle que l'acheteur applique aux vendeurs
 * (src/lib/badge.ts) -- le vendeur se voit donc avec les yeux de son client.
 */
export async function GET(req: Request) {
  const account = new URL(req.url).searchParams.get("account")?.trim() ?? "";

  if (!account) {
    return NextResponse.json({ error: "compte manquant" }, { status: 400 });
  }

  const result = await checkBadge(account);
  return NextResponse.json(
    { account, mode: MODE, ...result, verified: result.status === "verified" },
    // "unknown" n'est pas un refus : on le signale comme tel au client.
    { status: result.status === "unknown" ? 503 : 200 },
  );
}
