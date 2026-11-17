import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";

/**
 * Cree l'agent et HEBERGE sa carte.
 *
 * C'est le point qui simplifie tout le parcours vendeur. Tant qu'il devait
 * heberger le fichier lui-meme, il fallait lui expliquer que l'empreinte porte
 * sur les octets bruts, qu'un retour a la ligne de trop la change, et qu'un
 * serveur qui re-serialise le JSON le fait rejeter par tous les acheteurs --
 * un probleme qu'on lui creait en lui confiant le fichier.
 *
 * En servant nous-memes exactement les octets haches, le probleme n'existe
 * plus. Le vendeur ne voit ni JSON, ni hash, ni URL a recopier.
 */
export const dynamic = "force-dynamic";

const DIR = join(process.cwd(), ".data", "agents");

type Body = {
  name?: string;
  description?: string;
  endpoint?: string;
  ownerAccount?: string;
  signingKey?: string;
  skillId?: string;
};

const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export async function POST(req: Request) {
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const name = (b.name ?? "").trim();
  const description = (b.description ?? "").trim();
  const endpoint = (b.endpoint ?? "").trim();
  const ownerAccount = (b.ownerAccount ?? "").trim();
  const signingKey = (b.signingKey ?? "").trim();
  const skillId = slug(b.skillId || "eth-direction-4h");

  const problems: string[] = [];
  if (!name) problems.push("your agent needs a name");
  if (!/^https?:\/\/.+/.test(endpoint)) problems.push("the endpoint must be an http(s) URL");
  if (ownerAccount.length < 20) problems.push("connect your wallet first");
  if (!signingKey.startsWith("ed25519:")) problems.push("missing the agent signing key");
  if (problems.length) return NextResponse.json({ error: problems.join(" · ") }, { status: 400 });

  const id = slug(name);
  const card = {
    name,
    description: description || `${name} publishes trading predictions sealed before the outcome.`,
    skills: [
      {
        id: skillId,
        name: skillId.replace(/-/g, " "),
        description: "Returns a direction with entry, stop loss and take profit, sealed at issue.",
        tags: ["trading", "signals"],
      },
    ],
    provider: { organization: "XSignals", url: "https://xsignals.vercel.app" },
    services: { signal: endpoint },
    concordium: {
      chainId: "ccd:testnet",
      cis8004: "",
      cis8: "<10081,0>",
      ownerAccount,
      signingKey,
    },
  };

  // Les octets servis plus tard sont EXACTEMENT ceux qu'on hache ici.
  const bytes = Buffer.from(JSON.stringify(card, null, 2) + "\n", "utf8");
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, `${id}.json`), bytes);

  const origin = new URL(req.url).origin;
  return NextResponse.json({
    agentId: id,
    url: `${origin}/a/${id}.json`,
    metadataHash: createHash("sha256").update(bytes).digest("hex"),
  });
}
