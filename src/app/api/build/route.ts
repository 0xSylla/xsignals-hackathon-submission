import { NextResponse } from "next/server";
import { platformConfigured } from "@/lib/chain";
import { createSession, OnboardError, parseRequest, publicView } from "@/lib/onboard";

/**
 * Ouvre un build. Appele par le MCP du builder, jamais avec une cle
 * privee : seulement la cle PUBLIQUE de scellement, generee sur sa machine.
 *
 *   POST { slug, name, description, skillId?, skillName?, signingKey, perSignalCcd?, perMonthCcd? }
 *   ->   { id, connectUrl, message, ... }   le builder ouvre connectUrl et signe
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!platformConfigured()) {
    return NextResponse.json({ error: "onboarding is not configured on this server" }, { status: 503 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON body expected" }, { status: 400 });
  }
  try {
    const base = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
    const s = await createSession(parseRequest(body), base);
    return NextResponse.json(publicView(s), { status: 201 });
  } catch (err) {
    if (err instanceof OnboardError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
