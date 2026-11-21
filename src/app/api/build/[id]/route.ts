import { NextResponse } from "next/server";
import { advance, getSession, publicView } from "@/lib/onboard";

/**
 * Ou en est un build. Le MCP et la page /connect l'interrogent.
 *
 * Interroger fait aussi AVANCER : si le travail s'est arrete en route (delai
 * de la fonction depasse, transaction pas encore finalisee), cet appel le
 * reprend la ou il en etait. Aucun cron necessaire.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let s = await getSession(id);
  if (!s) return NextResponse.json({ error: "unknown session" }, { status: 404 });
  if (s.status === "provisioning") s = (await advance(id)) ?? s;
  return NextResponse.json(publicView(s));
}
