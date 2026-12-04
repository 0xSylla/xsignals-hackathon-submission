import { getCard } from "@/lib/store";

/**
 * Sert la carte d'un agent, AUX OCTETS PRES.
 *
 * On renvoie le contenu tel quel, sans re-serialiser : c'est la condition pour
 * que le hash recalcule par un acheteur corresponde a celui grave on-chain.
 *
 * Les cartes sont hebergees par la plateforme (inscription en un geste,
 * stockees en base).
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!/^[a-z0-9-]{1,40}\.json$/.test(file)) {
    return new Response("not found", { status: 404 });
  }
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

  const hosted = await getCard(file.replace(/\.json$/, ""));
  if (hosted === null) return new Response("not found", { status: 404 });
  return new Response(Buffer.from(hosted, "utf8"), { headers });
}
