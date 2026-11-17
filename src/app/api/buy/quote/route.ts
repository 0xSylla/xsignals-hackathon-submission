import { NextResponse } from "next/server";
import { hasVerifiedBadge } from "@/lib/badge";
import { PAYMENT_MODE } from "@/lib/mode";
import { fetchAgentCard, findAgents, verifyCardHash } from "@/lib/registry";
import { mutate } from "@/lib/store";
import type { PaymentRequirements } from "@/lib/x402";

/**
 * Etape 1 de l'achat : les controles, puis les conditions de paiement.
 *
 * On s'arrete AVANT de payer, parce qu'en mode chain c'est le wallet de
 * l'acheteur qui signe -- le serveur n'a pas sa cle et ne doit pas l'avoir.
 */
export const dynamic = "force-dynamic";

export type Step = { label: string; detail: string; ok: boolean | null };

export async function POST(req: Request) {
  const agentId = new URL(req.url).searchParams.get("agent")?.trim() ?? "";
  const steps: Step[] = [];

  const entries = await findAgents("");
  const entry = entries.find((e) => e.tokenId === agentId);
  if (!entry) return NextResponse.json({ error: `unknown agent: ${agentId}` }, { status: 404 });

  const { card, rawHash } = await fetchAgentCard(entry.agentUri);
  const cardOk = verifyCardHash(rawHash, entry.metadataHash);
  steps.push({
    label: "agent card",
    detail: cardOk ? "matches the fingerprint on chain" : "altered since registration",
    ok: cardOk,
  });

  const badged = cardOk ? await hasVerifiedBadge(entry.ownerAccount) : null;
  steps.push({
    label: "verified human",
    detail: badged === null ? "not checked" : badged ? "a real person stands behind it" : "nobody",
    ok: badged,
  });

  if (!cardOk || !badged) {
    const reason = !cardOk
      ? "agent card altered after registration"
      : "no verified human behind this agent";
    steps.push({ label: "refused", detail: reason, ok: false });
    mutate((db) => void db.refusals.push({ at: new Date().toISOString(), agentId, reason }));
    return NextResponse.json({ steps, refused: reason });
  }

  const endpoint = card.services?.signal ?? "";
  let first: Response;
  try {
    first = await fetch(endpoint, { cache: "no-store" });
  } catch {
    steps.push({ label: "endpoint", detail: "unreachable", ok: false });
    return NextResponse.json({ steps, unreachable: true });
  }

  if (first.status === 204) {
    steps.push({ label: "live signal", detail: "nothing right now", ok: null });
    return NextResponse.json({ steps, idle: true });
  }
  if (first.status !== 402) {
    steps.push({ label: "endpoint", detail: `unexpected HTTP ${first.status}`, ok: false });
    return NextResponse.json({ steps, unreachable: true });
  }

  const requirements = (await first.json()) as PaymentRequirements;
  const terms = requirements.accepts[0];
  steps.push({ label: "price", detail: `${terms.amount} CCD`, ok: null });

  return NextResponse.json({ steps, endpoint, terms, mode: PAYMENT_MODE });
}
