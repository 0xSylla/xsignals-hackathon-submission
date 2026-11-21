import { NextResponse } from "next/server";
import { BOUNDS } from "@/lib/execution";
import { priceNow } from "@/lib/price";

/**
 * Le prix de reference contre lequel XSignals controle chaque signal a
 * l'emission. Public : un bot peut s'y caler avant d'emettre.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const price = await priceNow();
    return NextResponse.json(
      {
        asset: "ETH",
        price,
        source: "Binance ETHUSDT spot",
        at: new Date().toISOString(),
        marketTolerance: BOUNDS.marketTolerance,
        limitMaxDistance: BOUNDS.limitMaxDistance,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "reference price unavailable" }, { status: 503 });
  }
}
