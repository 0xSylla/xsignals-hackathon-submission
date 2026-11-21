import { parseBacktest, type Backtest } from "./backtest";
import { describeExecution, executionOf, type Execution } from "./execution";
import { checkConcordiumBadge } from "./concordium-mcp";
import { fetchAgentCard, findAgents, verifyCardHash, type AgentCard, type RegistryEntry } from "./registry";
import { liveRecord, type LiveRecord } from "./record";
import { identityOf } from "./sales";
import { scoreboard, type OwnerScore } from "./score";
import { agentStatus, type AgentStatus } from "./status";
import { snapshot, type Db } from "./store";
import { refreshTrades, type OpenTrade } from "./trades";
import { DEFAULT_MONTHLY_CCD, DEFAULT_PRICE_CCD } from "./x402";

/**
 * Tout ce qu'on montre d'un agent, rassemble une fois : la carte (engagee
 * on-chain), l'identite de son proprietaire actuel, son bilan live et son etat.
 * Sert au marche et a la page de l'agent, pour qu'ils disent la meme chose.
 */
export type AgentProfile = {
  id: string;
  entry: RegistryEntry;
  name: string;
  description: string;
  /** "ETH · 1h", si la carte le declare. */
  market: string | null;
  execution: Execution;
  executionText: string;
  pricing: { perSignalCcd: string; perMonthCcd: string };
  identity: "verified" | "unverified" | "unknown";
  record: LiveRecord;
  /** Les chiffres de backtest DECLARES par le builder, non verifies. */
  backtest: Backtest | null;
  status: AgentStatus;
  /** Le bilan de l'operateur, partage par tous ses agents. */
  operator: OwnerScore | null;
  card: AgentCard | null;
  /** Les octets servis a l'adresse de la carte correspondent a l'empreinte enregistree. */
  cardMatches: boolean;
};

export type Market = { profiles: AgentProfile[]; db: Db; open: OpenTrade[] };

export async function loadMarket(): Promise<Market> {
  // Constate d'abord les trades qui viennent de se terminer : la page ne
  // montre pas un etat d'hier.
  const { open } = await refreshTrades().catch(() => ({ open: [] as OpenTrade[] }));
  const db = await snapshot();
  const entries = await findAgents("").catch(() => [] as RegistryEntry[]);
  const board = scoreboard(db, entries, open);

  const identities = new Map<string, AgentProfile["identity"]>();
  await Promise.all(
    [...new Set(entries.map((e) => e.ownerAccount))].map(async (o) => {
      const s = (await identityOf(o).catch(() => null))?.status;
      identities.set(o, s === "verified" ? "verified" : s === "unknown" || !s ? "unknown" : "unverified");
    }),
  );

  const profiles = await Promise.all(
    entries.map(async (entry): Promise<AgentProfile> => {
      const fetched = await fetchAgentCard(entry.agentUri).catch(() => null);
      const card = fetched?.card ?? null;
      const execution = card ? executionOf(card as never) : executionOf({});
      const tf = card?.xsignals?.strategy?.timeframe;
      return {
        id: entry.tokenId,
        entry,
        name: card?.name ?? entry.tokenId,
        description: card?.description ?? "",
        market: tf ? `${card?.xsignals?.strategy?.asset ?? "ETH"} · ${tf}` : null,
        execution,
        executionText: describeExecution(execution),
        pricing: {
          perSignalCcd: card?.xsignals?.pricing?.perSignalCcd ?? DEFAULT_PRICE_CCD,
          perMonthCcd: card?.xsignals?.pricing?.perMonthCcd ?? DEFAULT_MONTHLY_CCD,
        },
        identity: identities.get(entry.ownerAccount) ?? "unknown",
        record: liveRecord(db, [entry.tokenId], open),
        backtest: (() => {
          try {
            return parseBacktest(card?.xsignals?.backtest);
          } catch {
            return null;
          }
        })(),
        status: agentStatus(entry.tokenId, db.commitments, open),
        operator: board.find((s) => s.ownerAccount === entry.ownerAccount) ?? null,
        card,
        cardMatches: !!fetched && verifyCardHash(fetched.rawHash, entry.metadataHash),
      };
    }),
  );
  // Les plus convaincants d'abord : du live, puis l'esperance, puis l'anciennete.
  profiles.sort((a, b) => (b.record.avgR ?? -99) - (a.record.avgR ?? -99) || b.record.daysLive - a.record.daysLive);
  return { profiles, db, open };
}

/** Ce qu'un acheteur (humain ou agent) lit d'un agent avant de payer. */
export function publicAgent(p: AgentProfile, base: string) {
  const r = p.record;
  return {
    id: p.id,
    name: p.name,
    market: p.market,
    description: p.description,
    identity: p.identity,
    onChain: p.entry.onChain ?? null,
    pricing: p.pricing,
    execution: p.executionText,
    forSaleNow: p.status.live,
    live: {
      firstSignalAt: r.firstSignalAt,
      daysLive: Math.floor(r.daysLive),
      closed: r.closed,
      open: r.open,
      winRate: r.winRate,
      avgR: r.avgR,
      totalR: r.totalR,
      maxDrawdownR: r.maxDrawdownR,
      unrealizedR: r.unrealizedR,
    },
    backtestDeclared: p.backtest ? { ...p.backtest, note: "declared by the builder, not verified by XSignals" } : null,
    urls: {
      page: `${base}/agents/${p.id}`,
      signal: `${base}/api/agents/${p.id}/signal`,
      subscribe: `${base}/api/agents/${p.id}/subscribe`,
    },
  };
}

export type TrustReport = {
  ok: boolean;
  checks: { cardMatchesFingerprint: boolean; verifiedHuman: boolean; concordiumBadge: boolean | null };
  reasons: string[];
};

/**
 * Les controles a faire AVANT de payer : la carte n'a pas ete changee depuis son
 * enregistrement, un humain verifie la possede, et le badge officiel de
 * Concordium la reconnait.
 */
export async function trustOf(p: AgentProfile): Promise<TrustReport> {
  // Le verificateur de Concordium tourne chez eux : une carte servie en local
  // (developpement) lui est injoignable. Ce n'est pas un badge invalide, c'est un
  // badge non verifiable -- on ne le compte ni pour ni contre.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(p.entry.agentUri);
  const badge = p.entry.onChain && !local
    ? await checkConcordiumBadge(p.entry.onChain.tokenAddress).then((b) => b.badge_valid).catch(() => false)
    : null;
  const reasons: string[] = [];
  if (!p.cardMatches) reasons.push("the agent card was altered after registration");
  if (p.identity !== "verified") reasons.push(p.identity === "unknown" ? "the owner's identity cannot be read right now" : "no verified human owns this agent");
  if (badge === false) reasons.push("the Concordium badge is not valid");
  return { ok: reasons.length === 0, checks: { cardMatchesFingerprint: p.cardMatches, verifiedHuman: p.identity === "verified", concordiumBadge: badge }, reasons };
}
