import { NextResponse } from "next/server";
import { loadMarket, publicAgent, trustOf } from "@/lib/profiles";

/**
 * Un agent, et les controles a faire avant de lui payer quoi que ce soit :
 * carte intacte, humain verifie, badge Concordium. `trust.ok` les resume.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const base = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
  const { profiles } = await loadMarket();
  const p = profiles.find((x) => x.id === id);
  if (!p) return NextResponse.json({ error: `unknown agent: ${id}` }, { status: 404 });
  return NextResponse.json({ ...publicAgent(p, base), trust: await trustOf(p) }, { headers: { "cache-control": "no-store" } });
}
