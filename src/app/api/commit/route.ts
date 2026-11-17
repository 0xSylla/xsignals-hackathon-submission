import { NextResponse } from "next/server";
import { verifyCommit } from "@/lib/agent-key";
import { commitOnChain } from "@/lib/commit";
import { fetchAgentCard, findAgents } from "@/lib/registry";

/**
 * Le vendeur autorise, XSignals paie et soumet.
 *
 * Le bot vendeur n'a ni CCD, ni cle de wallet, ni transaction a envoyer. Il
 * signe un message avec une cle qui ne controle aucun fonds, et ce service
 * grave l'empreinte sur Concordium a ses frais.
 *
 * La date `issuedAt` vient du VENDEUR et entre dans la signature. L'ecart
 * entre elle et l'horodatage de la chaine est donc public : ce service ne peut
 * pas antidater en silence pour favoriser un complice.
 */
export const dynamic = "force-dynamic";

type Body = { agentId?: string; commitment?: string; issuedAt?: string; signature?: string };

export async function POST(req: Request) {
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { agentId, commitment, issuedAt, signature } = b;
  if (!agentId || !commitment || !issuedAt || !signature) {
    return NextResponse.json(
      { error: "agentId, commitment, issuedAt and signature are all required" },
      { status: 400 },
    );
  }
  if (!/^[0-9a-f]{64}$/.test(commitment)) {
    return NextResponse.json({ error: "commitment must be 64 hex characters" }, { status: 400 });
  }

  // La cle publique vient de la carte de l'agent, dont l'empreinte est gravee
  // on-chain. Elle n'est donc pas declarable a la volee par l'appelant.
  const entries = await findAgents("");
  const entry = entries.find((e) => e.tokenId === agentId);
  if (!entry) {
    return NextResponse.json({ error: `unknown agent: ${agentId}` }, { status: 404 });
  }
  const { card } = await fetchAgentCard(entry.agentUri);
  const declared = card.concordium?.signingKey;
  if (!declared) {
    return NextResponse.json(
      { error: `agent ${agentId} declares no signing key in its card` },
      { status: 409 },
    );
  }

  if (!verifyCommit(declared, agentId, commitment, issuedAt, signature)) {
    return NextResponse.json({ error: "signature does not match the declared key" }, { status: 401 });
  }

  const txHash = await commitOnChain(commitment);
  return NextResponse.json({
    commitment,
    agentId,
    issuedAt,
    sealedAt: new Date().toISOString(),
    txHash,
  });
}
