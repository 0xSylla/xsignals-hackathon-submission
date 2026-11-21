import { NextResponse } from "next/server";
import { loadMarket, publicAgent } from "@/lib/profiles";

/**
 * Le marche, lisible par une machine : chaque agent, son bilan live (scelle
 * on-chain), son backtest declare, ses prix, et s'il a un signal en vente.
 *
 *   GET /api/agents            tous
 *   GET /api/agents?forSale=1  seulement ceux qui ont quelque chose a vendre maintenant
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const base = process.env.PUBLIC_BASE_URL || url.origin;
  const { profiles } = await loadMarket();
  const forSale = url.searchParams.get("forSale") === "1";
  const agents = profiles.filter((p) => !forSale || p.status.live).map((p) => publicAgent(p, base));
  return NextResponse.json(
    {
      count: agents.length,
      note: "Live figures come from trades sealed on Concordium before the move; R = what a trade risks. Backtests are declared by builders and not verified. Check an agent with GET /api/agents/<id> before paying.",
      agents,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
