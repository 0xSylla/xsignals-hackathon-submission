import { NextResponse } from "next/server";
import { fetchAgentCard, findAgents } from "@/lib/registry";
import { verifySeal, type Signal } from "@/lib/signal";
import { encodeDirectProof } from "@/lib/x402";

/**
 * Etape 2 : on rejoue l'appel avec la preuve de paiement, puis on controle le
 * sceau. C'est ce dernier controle qui empeche un vendeur de sceller une chose
 * et d'en livrer une autre.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const agentId = new URL(req.url).searchParams.get("agent")?.trim() ?? "";
  const { nonce, txHash } = (await req.json()) as { nonce?: string; txHash?: string };
  if (!nonce || !txHash) {
    return NextResponse.json({ error: "nonce and txHash are required" }, { status: 400 });
  }

  const entries = await findAgents("");
  const entry = entries.find((e) => e.tokenId === agentId);
  if (!entry) return NextResponse.json({ error: `unknown agent: ${agentId}` }, { status: 404 });

  const { card } = await fetchAgentCard(entry.agentUri);
  const endpoint = card.services?.signal ?? "";

  const res = await fetch(endpoint, {
    headers: { "x-payment": encodeDirectProof({ nonce, txHash }) },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { reason?: string; error?: string };
    return NextResponse.json({
      steps: [
        {
          label: "delivery",
          detail: body.reason ?? body.error ?? `rejected: HTTP ${res.status}`,
          ok: false,
        },
      ],
      bought: false,
    });
  }

  const { signal, commitment, txHash: sealTx } = (await res.json()) as {
    signal: Signal;
    commitment: string;
    txHash: string | null;
  };
  const sealOk = verifySeal(signal, commitment);

  return NextResponse.json({
    steps: [
      {
        label: "seal",
        detail: sealOk ? "matches what was committed before the move" : "DOES NOT MATCH",
        ok: sealOk,
      },
    ],
    bought: sealOk,
    signal: sealOk ? signal : null,
    txHash: sealTx,
  });
}
