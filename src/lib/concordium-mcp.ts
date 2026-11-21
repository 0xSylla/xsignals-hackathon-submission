/**
 * Client minimal du serveur MCP heberge par Concordium.
 *
 * Il connait les adresses des contrats CIS-8004 / CIS-8 et leurs schemas, et
 * il construit des transactions pretes a signer SANS jamais detenir de cle.
 * On n'a donc ni adresse de contrat ni schema a maintenir de notre cote : le
 * jour ou Concordium redeploie, rien ne change ici.
 *
 * Le protocole est du JSON-RPC sur HTTP. Pas besoin du SDK MCP complet pour
 * appeler des outils.
 */

const ENDPOINT = process.env.CONCORDIUM_MCP_ENDPOINT || "https://agent-registry-mcp.concordium.com/mcp";
export const MCP_NETWORK = (process.env.CCD_NETWORK ?? "testnet") === "mainnet" ? "mainnet" : "testnet";

let nextId = 1;

export class McpError extends Error {}

/** Appelle un outil et renvoie son resultat, deja decode du JSON quand c'en est. */
export async function callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: { network: MCP_NETWORK, ...args } },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new McpError(`${name}: HTTP ${res.status}`);

  const body = (await res.json()) as {
    error?: { message?: string };
    result?: { isError?: boolean; content?: { type: string; text?: string }[] };
  };
  if (body.error) throw new McpError(`${name}: ${body.error.message ?? "erreur MCP"}`);

  const text = body.result?.content?.find((c) => c.type === "text")?.text ?? "";
  if (body.result?.isError) throw new McpError(`${name}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

/** L'enregistrement on-chain d'un agent, tel que le renvoie `agent_of`. */
export type OnChainAgent = {
  token_id: string;
  token_address: string;
  owner_account: string;
  agent_uri: string | null;
  metadata_hash_hex: string | null;
  agent_wallet: string | null;
  status: "Active" | "Revoked" | string;
};

export async function agentOf(tokenId: string | number): Promise<OnChainAgent | null> {
  const r = await callTool<OnChainAgent | null>("agent_of", { token_id: Number(tokenId) });
  return r && typeof r === "object" && "token_address" in r ? r : null;
}

/** Le verdict officiel : carte enregistree, bien formee, empreinte conforme a la chaine. */
export type BadgeVerdict = { badge_valid: boolean; checks: Record<string, boolean | string>; issues: unknown[] };

export async function checkConcordiumBadge(tokenAddress: string): Promise<BadgeVerdict> {
  return callTool<BadgeVerdict>("check_badge", { id: tokenAddress });
}
