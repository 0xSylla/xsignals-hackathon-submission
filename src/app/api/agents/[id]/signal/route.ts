import { NextResponse } from "next/server";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import {
  activeSubscription,
  getAgent,
  ownerStanding,
  perSignalTerms,
  subscriptionTerms,
  SUBSCRIPTION_DAYS,
  type Agent,
} from "@/lib/sales";
import { forSale } from "@/lib/trades";
import {
  decodeDirectProof,
  directTerms,
  paymentRequired,
  verifyAndSettle,
  verifyDirectPayment,
  type SettleResponse,
} from "@/lib/x402";

export const dynamic = "force-dynamic";

/**
 * Le signal en ligne d'un agent. Trois facons d'y acceder :
 *
 *   Authorization: Bearer <jeton>   abonne actif : gratuit, autant de fois qu'il veut
 *   PAYMENT-SIGNATURE               x402 standard, paye DIRECTEMENT au builder
 *   x-payment                       transfert direct depuis un wallet navigateur
 *
 * Sans rien de tout ca : 402, avec le prix au signal, et l'offre d'abonnement.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const agent = await getAgent(id);
  if (!agent) return NextResponse.json({ error: `unknown agent: ${id}` }, { status: 404 });

  // Le proprietaire actuel est-il toujours un humain verifie ? Sinon on ne
  // vend rien, et on le dit des la premiere question. Seul un abonne deja
  // paye garde son acces jusqu'a son echeance.
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+([0-9a-f]{64})$/i)?.[1];
  if (!bearer) {
    const standing = await ownerStanding(agent);
    if (!standing.ok) return NextResponse.json({ error: standing.error, reason: standing.reason }, { status: standing.status });
  }

  // Le plus recent des trades encore vendables. Un trade dont le prix a deja
  // fait trop de chemin ne se vend plus -- ni a l'unite, ni aux abonnes -- mais
  // reste juge jusqu'a son stop ou son objectif. Seule exception : un paiement
  // wallet deja parti sur la foi d'une offre faite quand il etait encore
  // vendable. Celui-la est livre.
  const directProof = request.headers.get("x-payment");
  const sale = await forSale(id).catch(() => null);
  if (sale === null) return NextResponse.json({ error: "price data unavailable, retry in a moment" }, { status: 503 });
  // Rien en cours : on ne demande pas d'argent. Sonder est gratuit.
  if (sale.kind === "none") return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (sale.kind === "stale" && !directProof) {
    return NextResponse.json(
      { error: "the live signal is no longer actionable", reason: sale.reason, note: "it stays open, and is scored when its stop or target is hit" },
      { status: 410, headers: { "cache-control": "no-store" } },
    );
  }
  const live = sale.commitment;
  const sealed = { signal: sale.signal };

  const url = new URL(request.url);
  const resourceUrl = `${url.origin}${url.pathname}`;
  const terms = perSignalTerms(agent);

  const deliver = (access: Record<string, unknown>, settlement?: SettleResponse) =>
    NextResponse.json(
      {
        signal: sealed.signal,
        commitment: live.commitment,
        txHash: live.txHash,
        access,
        note: "Recompute sha256 of the signal and compare it to commitment. They must match.",
      },
      {
        headers: {
          "cache-control": "no-store",
          ...(settlement ? { "PAYMENT-RESPONSE": encodePaymentResponseHeader(settlement) } : {}),
        },
      },
    );

  // --- abonne ---------------------------------------------------------------
  if (bearer) {
    const sub = await activeSubscription(id, bearer.toLowerCase());
    if (sub) return deliver({ kind: "subscription", subscriptionId: sub.id, expiresAt: sub.expiresAt });
    return challenge(agent, resourceUrl, "subscription unknown or expired");
  }

  // --- au signal, x402 standard ----------------------------------------------
  const standard = request.headers.get("payment-signature");
  if (standard) {
    let payload;
    try {
      payload = decodePaymentSignatureHeader(standard);
    } catch {
      return challenge(agent, resourceUrl, "unreadable PAYMENT-SIGNATURE header");
    }
    const result = await verifyAndSettle(payload, terms);
    if (!result.ok) return challenge(agent, resourceUrl, result.reason);
    return deliver({ kind: "single", paidTo: terms.payTo, transaction: result.settlement.transaction }, result.settlement);
  }

  // --- au signal, wallet navigateur ------------------------------------------
  const direct = decodeDirectProof(directProof);
  if (direct) {
    const check = await verifyDirectPayment(url.pathname, direct, terms);
    if (!check.ok) return challenge(agent, resourceUrl, check.reason);
    return deliver({ kind: "single", paidTo: terms.payTo, transaction: direct.txHash });
  }

  return challenge(agent, resourceUrl);
}

/**
 * Le 402. L'en-tete PAYMENT-REQUIRED porte le prix au signal, au standard x402 :
 * c'est la que tout client x402 le cherche. Le corps ajoute l'offre
 * d'abonnement, et les conditions du paiement direct pour le wallet.
 */
async function challenge(agent: Agent, resourceUrl: string, error?: string) {
  const terms = perSignalTerms(agent);
  const required = await paymentRequired(resourceUrl, `One live signal from ${agent.card.name}`, terms, error);
  const sub = subscriptionTerms(agent);
  return NextResponse.json(
    {
      ...required,
      direct: directTerms(new URL(resourceUrl).pathname, terms),
      subscription: {
        url: resourceUrl.replace(/\/signal$/, "/subscribe"),
        priceCcd: sub.priceCcd,
        days: SUBSCRIPTION_DAYS,
        note: "POST there and pay once: every signal for the period, with no further payment.",
      },
    },
    {
      status: 402,
      headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(required), "cache-control": "no-store" },
    },
  );
}
