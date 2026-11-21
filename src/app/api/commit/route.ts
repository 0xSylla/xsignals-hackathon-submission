import { NextResponse } from "next/server";
import { verifyCommit } from "@/lib/agent-key";
import { commitOnChain } from "@/lib/commit";
import { checkAtIssue, executionOf } from "@/lib/execution";
import { priceNow } from "@/lib/price";
import { signingKeyOf } from "@/lib/registry";
import { getAgent, ownerStanding } from "@/lib/sales";
import { seal, type Signal } from "@/lib/signal";
import { addCommitment, sealSignal, sealedOf } from "@/lib/store";

/**
 * Le builder autorise, XSignals grave, garde et vend.
 *
 * Le bot n'a ni CCD, ni cle de wallet, ni serveur a exposer. Il fait UN appel
 * sortant par decision : l'empreinte, sa signature, et le contenu scelle.
 *
 * Le contenu est garde par la plateforme, secret jusqu'a la vente ou
 * l'echeance. C'est ce qui permet de vendre a la place du vendeur -- et ce qui
 * fait qu'un signal jamais vendu est juge comme les autres : le vendeur ne peut
 * pas soustraire ses mauvais appels au bilan en refusant de les vendre.
 *
 * La date `issuedAt` vient du VENDEUR et entre dans la signature. L'ecart
 * entre elle et l'horodatage de la chaine est donc public : ce service ne peut
 * pas antidater en silence pour favoriser un complice.
 */
export const dynamic = "force-dynamic";

type Body = {
  agentId?: string;
  commitment?: string;
  issuedAt?: string;
  signature?: string;
  signal?: Signal;
  /** Verifie tout, ne grave rien, ne stocke rien. Pour tester une integration. */
  dryRun?: boolean;
};

/** Un engagement emis trop loin du present est refuse : on ne grave pas le passe. */
const MAX_SKEW_MS = 5 * 60_000;

export async function POST(req: Request) {
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { agentId, commitment, issuedAt, signature, signal, dryRun } = b;
  if (!agentId || !commitment || !issuedAt || !signature || !signal) {
    return NextResponse.json(
      { error: "agentId, commitment, issuedAt, signature and signal are all required" },
      { status: 400 },
    );
  }
  if (!/^[0-9a-f]{64}$/.test(commitment)) {
    return NextResponse.json({ error: "commitment must be 64 hex characters" }, { status: 400 });
  }

  // Le contenu doit etre EXACTEMENT ce qui a ete scelle. Sinon on graverait une
  // empreinte, et on vendrait autre chose.
  const recomputed = seal(signal);
  if (recomputed !== commitment) {
    return NextResponse.json(
      {
        error: "the signal does not hash to the commitment",
        expected: recomputed,
        hint: "sha256 of the canonical JSON: keys sorted, no spaces, numbers as JavaScript writes them (1800, not 1800.0)",
      },
      { status: 400 },
    );
  }
  if (signal.agentId !== agentId || signal.issuedAt !== issuedAt) {
    return NextResponse.json({ error: "signal.agentId and signal.issuedAt must match the envelope" }, { status: 400 });
  }
  const skew = Math.abs(Date.now() - new Date(issuedAt).getTime());
  if (!Number.isFinite(skew) || skew > MAX_SKEW_MS) {
    return NextResponse.json(
      { error: `issuedAt is ${Math.round(skew / 1000)}s from now: commit at the moment you decide` },
      { status: 400 },
    );
  }

  // La cle publique vient de la carte de l'agent, dont l'empreinte est gravee
  // on-chain. Elle n'est donc pas declarable a la volee par l'appelant.
  const agent = await getAgent(agentId);
  if (!agent) {
    return NextResponse.json({ error: `unknown agent: ${agentId}` }, { status: 404 });
  }
  const { card } = agent;
  const declared = signingKeyOf(card);
  if (!declared) {
    return NextResponse.json(
      { error: `agent ${agentId} declares no signing key in its card` },
      { status: 409 },
    );
  }

  if (!verifyCommit(declared, agentId, commitment, issuedAt, signature)) {
    return NextResponse.json({ error: "signature does not match the declared key" }, { status: 401 });
  }

  // Un engagement grave au nom d'un agent dont le proprietaire n'est plus
  // verifie alimenterait un bilan que plus personne ne garantit.
  const standing = await ownerStanding(agent);
  if (!standing.ok) return NextResponse.json({ error: standing.error, reason: standing.reason }, { status: standing.status });

  // Le trade doit avoir pu exister au moment de l'emission, selon l'execution
  // que la carte engage. Sans prix de reference, on ne grave rien plutot que de
  // graver un signal invérifiable.
  const exec = executionOf(card);
  let reference: number;
  try {
    reference = await priceNow();
  } catch {
    return NextResponse.json({ error: "reference price unavailable, retry in a moment" }, { status: 503 });
  }
  const invalid = checkAtIssue(signal, exec, reference);
  if (invalid) {
    return NextResponse.json(
      { error: invalid, referencePrice: reference, execution: exec },
      { status: 422 },
    );
  }

  if (dryRun) {
    return NextResponse.json({ ok: true, dryRun: true, note: "everything checks out; nothing was sealed or stored" });
  }

  // Un engagement ne se grave qu'une fois.
  if (await sealedOf(commitment)) {
    return NextResponse.json({ error: "this commitment is already sealed" }, { status: 409 });
  }

  const txHash = await commitOnChain(commitment);

  // Le contenu d'abord, puis l'engagement public : un engagement sans contenu
  // serait un signal impossible a vendre et a juger.
  await sealSignal({ commitment, signal });
  await addCommitment({
    commitment,
    agentId,
    issuedAt,
    txHash,
    orderType: exec.orderType,
    staleAtTargetPct: exec.staleAtTargetPct,
    staleAtStopPct: exec.staleAtStopPct,
    referencePrice: reference,
  });

  return NextResponse.json({
    commitment,
    agentId,
    issuedAt,
    sealedAt: new Date().toISOString(),
    txHash,
  });
}
