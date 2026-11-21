import { after, NextResponse } from "next/server";
import { advance, confirmSession, OnboardError, publicView } from "@/lib/onboard";

/**
 * Le builder a signe. On verifie la signature et l'identite, puis la
 * plateforme se met au travail -- APRES avoir repondu, pour que la page
 * affiche la progression au lieu d'attendre une minute en silence.
 *
 *   POST { account, signature }   signature = celle renvoyee par signMessage
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let body: { account?: unknown; signature?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON body expected" }, { status: 400 });
  }
  try {
    const s = await confirmSession(id, String(body.account ?? ""), body.signature);
    after(() => advance(id));
    return NextResponse.json(publicView(s), { status: 202 });
  } catch (err) {
    if (err instanceof OnboardError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
