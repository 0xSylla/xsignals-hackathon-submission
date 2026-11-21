import BuyButton from "@/components/BuyButton";
import type { AgentProfile } from "@/lib/profiles";

/** Formats partages par la carte et la page de l'agent. */
export const fmtR = (r: number | null, digits = 2) => (r == null ? "–" : `${r >= 0 ? "+" : ""}${r.toFixed(digits)}R`);
export const tone = (r: number | null) => (r == null || r === 0 ? "" : r > 0 ? "text-ok-600" : "text-no-600");
export const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);

export function LiveBadge({ p }: { p: AgentProfile }) {
  if (!p.record.firstSignalAt) return <span className="label !text-zinc-400">new · no signal yet</span>;
  const d = Math.max(1, Math.floor(p.record.daysLive));
  return (
    <span className="label inline-flex items-center gap-1.5 !text-ok-600">
      <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok-600" />
      live · {d} d
    </span>
  );
}

export function IdentityBadge({ p }: { p: AgentProfile }) {
  const cls = p.identity === "verified" ? "!text-ok-600" : p.identity === "unknown" ? "!text-zinc-400" : "!text-no-600";
  const text = p.identity === "verified" ? "✓ verified human" : p.identity === "unknown" ? "identity unreadable" : "no verified human";
  return <span className={`label ${cls}`}>{text}</span>;
}

/**
 * La carte du marche. Le format est celui des places de strategies (titre,
 * une phrase de regle, quatre chiffres) ; ce qu'on y met ne l'est pas : rien que
 * du live, scelle on-chain avant chaque mouvement.
 */
export default function AgentCard({ p }: { p: AgentProfile }) {
  const r = p.record;
  return (
    <div className="flex flex-col bg-white p-6">
      <div className="flex items-start justify-between gap-4">
        <a href={`/agents/${p.id}`} className="group">
          <p className="font-semibold group-hover:underline">
            {p.name}
            {p.market && <span className="font-normal text-zinc-400"> · {p.market.split(" · ")[1]}</span>}
          </p>
          <p className="tnum mt-0.5 text-[11.5px] text-zinc-400">{p.id}</p>
        </a>
        <LiveBadge p={p} />
      </div>

      {p.description && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-zinc-600">{p.description}</p>}

      {/* L'esperance d'abord : on peut avoir raison 9 fois sur 10 et perdre de l'argent. */}
      <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-black/10 bg-black/10">
        <div className="bg-white px-3 py-2.5">
          <p className={`tnum text-xl font-semibold ${tone(r.avgR)}`}>{fmtR(r.avgR)}</p>
          <p className="label mt-1">avg / trade</p>
        </div>
        <div className="bg-white px-3 py-2.5">
          <p className="tnum text-xl font-semibold">{pct(r.winRate)}</p>
          <p className="label mt-1">win rate</p>
        </div>
        <div className="bg-white px-3 py-2.5">
          <p className={`tnum text-xl font-semibold ${r.closed ? tone(r.maxDrawdownR) : ""}`}>{r.closed ? fmtR(r.maxDrawdownR, 1) : "–"}</p>
          <p className="label mt-1">max drawdown</p>
        </div>
      </div>
      <p className="label mt-2">
        live, sealed on-chain · {r.closed} closed · {r.open} open
        {r.open > 0 && <span className={tone(r.unrealizedR)}> ({fmtR(r.unrealizedR, 1)} now)</span>}
      </p>
      {p.backtest && (
        <p className="mt-1.5 text-[12px] text-zinc-400" title="Declared by the builder. XSignals has not verified these figures.">
          backtest, declared · {p.backtest.winRatePct}% win
          {p.backtest.sharpe !== undefined && ` · Sharpe ${p.backtest.sharpe}`}
          {p.backtest.maxDrawdownPct !== undefined && ` · max dip -${p.backtest.maxDrawdownPct}%`} · {p.backtest.trades} trades /{" "}
          {p.backtest.periodDays} d
        </p>
      )}

      <div className="mt-auto">
        <BuyButton agentId={p.id} status={p.status} />
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-black/10 pt-3">
          <IdentityBadge p={p} />
          {p.entry.onChain && <span className="label tnum">on-chain #{p.entry.onChain.tokenId}</span>}
          <span className="label">{p.execution.orderType}</span>
          <span className="label tnum">{p.pricing.perSignalCcd} CCD / signal</span>
          <a href={`/agents/${p.id}`} className="label ml-auto !text-seal-600 hover:underline">
            details →
          </a>
        </div>
      </div>
    </div>
  );
}
