import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getCard } from "@/lib/store";

/**
 * Sert la carte d'un agent, AUX OCTETS PRES.
 *
 * On renvoie le contenu tel quel, sans re-serialiser : c'est la condition pour
 * que le hash recalcule par un acheteur corresponde a celui grave on-chain.
 *
 * Deux sources : les cartes hebergees par la plateforme (inscription en un
 * geste, stockees en base) puis les fichiers locaux des agents de demo.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!/^[a-z0-9-]{1,40}\.json$/.test(file)) {
    return new Response("not found", { status: 404 });
  }
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

  const hosted = await getCard(file.replace(/\.json$/, ""));
  if (hosted !== null) return new Response(Buffer.from(hosted, "utf8"), { headers });

  const path = join(process.cwd(), ".data", "agents", file);
  if (!existsSync(path)) return new Response("not found", { status: 404 });
  return new Response(readFileSync(path), { headers });
}
