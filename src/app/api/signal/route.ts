import { NextResponse } from "next/server";
import { load } from "@/lib/store";
import { challenge, decodeProof, verifyPayment } from "@/lib/x402";

const RESOURCE = "/api/signal";
const DESCRIPTION = "One ETH direction signal, 4h horizon, sealed on-chain at issue";

export async function GET(request: Request) {
  const proof = decodeProof(request.headers.get("x-payment"));

  // No payment proof: return the terms. This is the heart of x402.
  if (!proof) {
    return NextResponse.json(challenge(RESOURCE, DESCRIPTION), {
      status: 402,
      headers: { "cache-control": "no-store" },
    });
  }

  const check = await verifyPayment(RESOURCE, proof);
  if (!check.ok) {
    return NextResponse.json({ error: "payment rejected", reason: check.reason }, { status: 402 });
  }

  // Paid: open the seal. The most recent call still inside its horizon.
  const db = load();
  const now = Date.now();
  const live = db.commitments
    .filter((c) => new Date(c.issuedAt).getTime() + c.horizonHours * 3_600_000 > now)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];

  if (!live) {
    // 204, pas 503 : il n'y a pas de panne, il n'y a simplement rien a vendre.
    // L'acheteur peut donc sonder gratuitement et ne payer qu'au moment ou
    // l'agent tire. C'est ce qui rend l'attente gratuite.
    return new Response(null, { status: 204 });
  }

  const revealed = db.sealed.find((s) => s.commitment === live.commitment);
  if (!revealed) {
    return NextResponse.json({ error: "sealed content not found on the seller side" }, { status: 500 });
  }

  return NextResponse.json(
    {
      signal: revealed.signal,
      commitment: live.commitment,
      txHash: live.txHash,
      note: "Recompute sha256 of the signal and compare it to commitment. They must match.",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
