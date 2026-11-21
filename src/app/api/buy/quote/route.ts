import { NextResponse } from "next/server";
import { hasVerifiedBadge } from "@/lib/badge";
import { checkConcordiumBadge } from "@/lib/concordium-mcp";
import { PAYMENT_MODE } from "@/lib/mode";
import { fetchAgentCard, findAgents, verifyCardHash } from "@/lib/registry";
import { addRefusal } from "@/lib/store";
import type { DirectTerms } from "@/lib/x402";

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

  let official: boolean | null = null;
  if (cardOk && badged && entry.onChain) {
    const verdict = await checkConcordiumBadge(entry.onChain.tokenAddress);
    official = verdict.badge_valid;
    steps.push({
      label: "Concordium badge",
      detail: official ? `valid · agent #${entry.onChain.tokenId}` : "invalid",
      ok: official,
    });
  }

  if (!cardOk || !badged || official === false) {
    const reason = !cardOk
      ? "agent card altered after registration"
      : !badged
        ? "no verified human behind this agent"
        : "Concordium badge invalid";
    steps.push({ label: "refused", detail: reason, ok: false });
    await addRefusal({ at: new Date().toISOString(), agentId, reason });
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
  if (first.status === 410) {
    // Un signal en cours, mais plus exploitable : on ne le fait pas payer.
    const why = (await first.json().catch(() => ({}))) as { reason?: string };
    steps.push({ label: "live signal", detail: `no longer sold: ${why.reason ?? "stale"}`, ok: null });
    return NextResponse.json({ steps, idle: true });
  }
  if (first.status !== 402) {
    steps.push({ label: "endpoint", detail: `unexpected HTTP ${first.status}`, ok: false });
    return NextResponse.json({ steps, unreachable: true });
  }

  // Un humain paie depuis son wallet navigateur : on lui transmet les
  // conditions du paiement direct. Les agents, eux, lisent l'en-tete
  // PAYMENT-REQUIRED et paient au standard x402.
  const body = (await first.json()) as { direct?: DirectTerms };
  const terms = body.direct;
  if (!terms) {
    steps.push({ label: "endpoint", detail: "no wallet payment offered", ok: false });
    return NextResponse.json({ steps, unreachable: true });
  }
  steps.push({ label: "price", detail: `${terms.amount} CCD`, ok: null });

  return NextResponse.json({ steps, endpoint, terms, mode: PAYMENT_MODE });
}
