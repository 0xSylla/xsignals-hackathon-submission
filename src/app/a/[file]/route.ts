import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Sert la carte d'un agent, AUX OCTETS PRES.
 *
 * On renvoie le contenu du fichier tel quel, sans re-serialiser : c'est la
 * condition pour que le hash recalcule par un acheteur corresponde a celui
 * grave on-chain.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!/^[a-z0-9-]{1,40}\.json$/.test(file)) {
    return new Response("not found", { status: 404 });
  }
  const path = join(process.cwd(), ".data", "agents", file);
  if (!existsSync(path)) return new Response("not found", { status: 404 });

  return new Response(readFileSync(path), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
