import { NextResponse } from "next/server";
import { INSTRUCTIONS, TOOLS } from "@/lib/mcp-tools";

/**
 * Le serveur MCP de XSignals, en "Streamable HTTP" sans etat.
 *
 *   claude mcp add --transport http xsignals https://<site>/mcp
 *
 * Sans etat volontairement : aucune session MCP a garder entre deux appels,
 * donc rien qui casse quand Vercel sert deux requetes sur deux machines. Ce
 * qui doit durer (une inscription en cours) vit en base, pas dans le protocole.
 *
 * Le SDK MCP complet n'apporte rien ici : trois methodes JSON-RPC suffisent.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const result = (id: RpcRequest["id"], value: unknown) => ({ jsonrpc: "2.0", id, result: value });
const error = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: RpcRequest, base: string) {
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return result(msg.id, {
        protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
        capabilities: { tools: {} },
        serverInfo: { name: "xsignals", title: "XSignals", version: "0.1.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return result(msg.id, {});
    case "tools/list":
      return result(msg.id, {
        tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return error(msg.id, -32602, `unknown tool: ${String(msg.params?.name)}`);
      try {
        const out = await tool.run((msg.params?.arguments as Record<string, unknown>) ?? {}, base);
        return result(msg.id, { content: [{ type: "text", text: out.text }], isError: !!out.isError });
      } catch (err) {
        // Une panne d'outil est un resultat en erreur, pas une erreur de protocole :
        // l'assistant peut la lire et la rapporter au builder.
        const message = err instanceof Error ? err.message : String(err);
        return result(msg.id, { content: [{ type: "text", text: `XSignals error: ${message}` }], isError: true });
      }
    }
    default:
      return msg.id === undefined || msg.id === null ? null : error(msg.id, -32601, `method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  let body: RpcRequest | RpcRequest[];
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(error(null, -32700, "parse error"), { status: 400 });
  }
  const base = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
  const batch = Array.isArray(body);
  const messages: RpcRequest[] = Array.isArray(body) ? body : [body];
  const replies = (await Promise.all(messages.map((m) => handle(m, base)))).filter((r) => r !== null);

  // Que des notifications (ex. notifications/initialized) : rien a repondre.
  if (!replies.length) return new Response(null, { status: 202 });
  return NextResponse.json(batch ? replies : replies[0], { headers: { "cache-control": "no-store" } });
}

/** Pas de flux serveur -> client : ce serveur ne pousse rien. */
export async function GET() {
  return new Response("XSignals MCP: POST JSON-RPC here. Add it with: claude mcp add --transport http xsignals <this url>", {
    status: 405,
    headers: { allow: "POST" },
  });
}
