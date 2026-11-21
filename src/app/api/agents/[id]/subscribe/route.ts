import { NextResponse } from "next/server";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { getAgent, ownerStanding, subscribe, subscriptionTerms, SUBSCRIPTION_DAYS, PLATFORM_FEE_BPS } from "@/lib/sales";
import { ccdToMicro, paymentRequired, verifyAndSettle } from "@/lib/x402";

export const dynamic = "force-dynamic";

/**
 * S'abonner a un agent : un paiement x402, 30 jours de signaux.
 *
 * L'abonnement est paye a la plateforme, qui garde sa commission et reverse
 * aussitot le reste au vendeur, on-chain. La reponse contient le jeton d'acces
 * -- une seule fois : on n'en garde que l'empreinte.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const agent = await getAgent(id);
  if (!agent) return NextResponse.json({ error: `unknown agent: ${id}` }, { status: 404 });

  // On n'encaisse rien pour un agent dont le proprietaire n'est plus verifie.
  const standing = await ownerStanding(agent);
  if (!standing.ok) return NextResponse.json({ error: standing.error, reason: standing.reason }, { status: standing.status });

  const url = new URL(request.url);
  const resourceUrl = `${url.origin}${url.pathname}`;
  const terms = subscriptionTerms(agent);
  const description = `${SUBSCRIPTION_DAYS} days of signals from ${agent.card.name}`;

  const challenge = async (error?: string) => {
    const required = await paymentRequired(resourceUrl, description, terms, error);
    return NextResponse.json(
      { ...required, platformFeePercent: Number(PLATFORM_FEE_BPS) / 100 },
      { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(required), "cache-control": "no-store" } },
    );
  };

  const header = request.headers.get("payment-signature");
  if (!header) return challenge();

  let payload;
  try {
    payload = decodePaymentSignatureHeader(header);
  } catch {
    return challenge("unreadable PAYMENT-SIGNATURE header");
  }

  const result = await verifyAndSettle(payload, terms);
  if (!result.ok) return challenge(result.reason);

  // L'abonne est le compte qui a paye : le facilitateur l'a verifie en signature.
  const subscriber =
    result.settlement.payer ?? String((payload.payload as { sender?: string }).sender ?? "");
  if (!subscriber) return NextResponse.json({ error: "payer unknown after settlement" }, { status: 500 });

  const { subscription, token, payout } = await subscribe({
    agent,
    subscriber,
    paidMicro: result.settlement.amount ?? ccdToMicro(terms.priceCcd),
    paymentTx: result.settlement.transaction,
  });

  return NextResponse.json(
    {
      token,
      note: "Keep this token: it is shown once. Send it as `Authorization: Bearer <token>` to the signal endpoint.",
      signalUrl: resourceUrl.replace(/\/subscribe$/, "/signal"),
      subscription: {
        id: subscription.id,
        agentId: subscription.agentId,
        subscriber: subscription.subscriber,
        expiresAt: subscription.expiresAt,
        paid: subscription.paid,
        platformFee: subscription.fee,
        sellerShare: subscription.sellerShare,
        paymentTx: subscription.paymentTx,
      },
      payout: { status: payout.status, to: payout.to, amount: payout.amount, txHash: payout.txHash, lastError: payout.lastError },
    },
    { headers: { "PAYMENT-RESPONSE": encodePaymentResponseHeader(result.settlement), "cache-control": "no-store" } },
  );
}
