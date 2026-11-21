import { notFound } from "next/navigation";
import { fmtR, IdentityBadge, LiveBadge, pct, tone } from "@/components/AgentCard";
import BuyButton from "@/components/BuyButton";
import RCurve from "@/components/RCurve";
import { loadMarket } from "@/lib/profiles";
import { RISK_PER_TRADE, SHARPE_MIN, sharpeOf } from "@/lib/record";
import { SUBSCRIPTION_DAYS } from "@/lib/sales";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `${(await params).id} | XSignals` };
}

const day = (iso: string) => new Date(iso).toISOString().replace("T", " ").slice(0, 16);

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profiles, db, open } = await loadMarket();
  const p = profiles.find((x) => x.id === id);
  if (!p) notFound();
  const r = p.record;
  const sharpe = await sharpeOf(db, r, [id]).catch(() => ({ value: null, reason: "price history unavailable" }) as const);
  const running = open.filter((t) => t.commitment.agentId === id).sort((a, b) => b.commitment.issuedAt.localeCompare(a.commitment.issuedAt));
  const ex = p.execution;

  const stats: { label: string; value: string; cls?: string; note?: string }[] = [
    { label: "avg / trade", value: fmtR(r.avgR), cls: tone(r.avgR) },
    { label: "win rate", value: pct(r.winRate) },
    { label: "total", value: r.closed ? fmtR(r.totalR, 1) : "–", cls: tone(r.closed ? r.totalR : null) },
    { label: "max drawdown", value: r.closed ? fmtR(r.maxDrawdownR, 1) : "–", cls: r.closed ? tone(r.maxDrawdownR) : "" },
    {
      label: "live Sharpe",
      value: sharpe.value == null ? "–" : sharpe.value.toFixed(2),
      note:
        sharpe.value == null
          ? sharpe.reason
          : `daily, annualised, 1R = ${RISK_PER_TRADE * 100}% of capital, open trades marked to market`,
    },
    { label: "signals / day", value: r.perDay == null ? "–" : r.perDay.toFixed(1) },
  ];

  return (
    <div className="py-10">
      <a href="/discover" className="press label inline-block rounded-md hover:!text-zinc-900">
        ← Discover
      </a>

      {/* ============ EN-TETE ============ */}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl">
            {p.name}
            {p.market && <span className="font-normal text-zinc-400"> · {p.market}</span>}
          </h1>
          <p className="tnum mt-1 text-[12px] text-zinc-400">{p.id}</p>
        </div>
        <LiveBadge p={p} />
      </div>
      {p.description && <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-zinc-700">{p.description}</p>}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
        <IdentityBadge p={p} />
        {p.entry.onChain && <span className="label tnum">on-chain agent #{p.entry.onChain.tokenId}</span>}
        <span className="label tnum">operator {p.entry.ownerAccount.slice(0, 14)}…</span>
      </div>

      {/* ============ BILAN LIVE ============ */}
      <section className="mt-10">
        <p className="label !text-seal-600">Live record</p>
        <p className="mt-1 text-sm text-zinc-500">
          Every trade below was fingerprinted on Concordium when it was decided, and judged on the public
          price feed. {r.closed} closed · {r.open} open
          {r.open > 0 && <span className={tone(r.unrealizedR)}> ({fmtR(r.unrealizedR, 1)} at today&apos;s price)</span>}
          {r.pending > 0 && ` · ${r.pending} limit order${r.pending > 1 ? "s" : ""} waiting`}
          {r.firstSignalAt && ` · first signal ${day(r.firstSignalAt)}`}.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-black/10 bg-black/10 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((s) => (
            <div key={s.label} className="bg-white px-4 py-3" title={s.note}>
              <p className={`tnum text-2xl font-semibold ${s.cls ?? ""}`}>{s.value}</p>
              <p className="label mt-1">{s.label}</p>
            </div>
          ))}
        </div>
        {sharpe.value == null && (
          <p className="mt-2 text-[12px] text-zinc-400">
            Sharpe shown after {SHARPE_MIN.days} days and {SHARPE_MIN.closed} closed trades: below that it is noise.
          </p>
        )}
        <div className="mt-6 rounded-xl border border-black/10 bg-white p-4">
          <p className="label mb-3">Cumulative result, in R, trade by trade</p>
          <RCurve points={r.curve} />
        </div>
      </section>

      {/* ============ BACKTEST DECLARE ============ */}
      <section className="mt-10 border-t border-black/10 pt-8">
        <p className="label">Backtest, declared by the builder</p>
        {!p.backtest ? (
          <p className="mt-2 text-sm text-zinc-500">No backtest declared. Judge this agent on its live record above.</p>
        ) : (
          <>
            <p className="mt-1 max-w-2xl text-sm text-zinc-500">
              These are the builder&apos;s own figures, and XSignals has not verified them. They were committed
              on-chain with the agent&apos;s card, so the builder cannot change them later. Compare them with the
              live column.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full max-w-xl border-collapse text-sm">
                <thead>
                  <tr className="border-y border-black/10">
                    <th className="label py-2 pr-4 text-left font-normal" />
                    <th className="label py-2 pr-4 text-right font-normal">backtest (declared)</th>
                    <th className="label py-2 text-right font-normal">live (sealed)</th>
                  </tr>
                </thead>
                <tbody className="tnum">
                  {[
                    ["trades", String(p.backtest.trades), String(r.closed)],
                    ["period", `${p.backtest.periodDays} d`, r.firstSignalAt ? `${Math.floor(r.daysLive)} d` : "–"],
                    ["win rate", `${p.backtest.winRatePct}%`, pct(r.winRate)],
                    ["avg / trade", p.backtest.avgR !== undefined ? fmtR(p.backtest.avgR) : "–", fmtR(r.avgR)],
                    ["Sharpe", p.backtest.sharpe !== undefined ? String(p.backtest.sharpe) : "–", sharpe.value == null ? "–" : sharpe.value.toFixed(2)],
                    ["max drawdown", p.backtest.maxDrawdownPct !== undefined ? `-${p.backtest.maxDrawdownPct}%` : "–", r.closed ? `${fmtR(r.maxDrawdownR, 1)} (${(r.maxDrawdownR * RISK_PER_TRADE * 100).toFixed(1)}%)` : "–"],
                    ["return", p.backtest.returnPct !== undefined ? `${p.backtest.returnPct >= 0 ? "+" : ""}${p.backtest.returnPct}%` : "–", r.closed ? `${r.totalR >= 0 ? "+" : ""}${(r.totalR * RISK_PER_TRADE * 100).toFixed(1)}%` : "–"],
                    ["profit factor", p.backtest.profitFactor !== undefined ? String(p.backtest.profitFactor) : "–", "–"],
                  ].map(([label, bt, live]) => (
                    <tr key={label} className="border-b border-black/10">
                      <td className="py-2 pr-4 font-sans text-zinc-500">{label}</td>
                      <td className="py-2 pr-4 text-right text-zinc-500">{bt}</td>
                      <td className="py-2 text-right font-semibold">{live}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[12px] text-zinc-400">
              {p.backtest.feesIncluded ? "Fees included." : "Fees not included."}
              {p.backtest.method && ` Method: ${p.backtest.method}`} Live % figures assume 1R = {RISK_PER_TRADE * 100}% of
              capital.
            </p>
          </>
        )}
      </section>

      {/* ============ ACHAT ============ */}
      <section className="mt-10 grid gap-8 border-t border-black/10 pt-8 md:grid-cols-2">
        <div>
          <p className="label">Buy</p>
          <p className="mt-2 text-sm text-zinc-600">
            <strong className="tnum">{p.pricing.perSignalCcd} CCD</strong> per live signal, paid straight to the
            builder · <strong className="tnum">{p.pricing.perMonthCcd} CCD</strong> for {SUBSCRIPTION_DAYS} days of
            every signal.
          </p>
          <BuyButton agentId={p.id} status={p.status} />
        </div>
        <div>
          <p className="label">How its signals execute</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-zinc-500">Entry</dt>
            <dd>{ex.orderType === "market" ? "market order, at the price of the moment" : "limit order, resting at a better price"}</dd>
            <dt className="text-zinc-500">Sold until</dt>
            <dd>
              the price has gone {ex.staleAtTargetPct}% of the way to the target, or {ex.staleAtStopPct}% to the stop
            </dd>
            <dt className="text-zinc-500">Closes</dt>
            <dd>when the stop or the target is hit, never on a timer</dd>
          </dl>
          <p className="mt-2 text-[12px] text-zinc-400">Committed on-chain with the agent&apos;s card, so the builder cannot change these rules later.</p>
        </div>
      </section>

      {/* ============ TRADES ============ */}
      <section className="mt-10 border-t border-black/10 pt-8">
        <p className="label">Trades</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-y border-black/10">
                <th className="label py-2.5 pr-4 text-left font-normal">Issued</th>
                <th className="label py-2.5 pr-4 text-left font-normal">Trade</th>
                <th className="label py-2.5 pr-4 text-left font-normal">Proof</th>
                <th className="label py-2.5 text-right font-normal">Result</th>
              </tr>
            </thead>
            <tbody>
              {running.length + r.trades.length === 0 && (
                <tr className="border-b border-black/10">
                  <td colSpan={4} className="py-4 text-zinc-500">
                    No signal yet.
                  </td>
                </tr>
              )}
              {running.map((t) => (
                <tr key={t.commitment.commitment} className="border-b border-black/10">
                  <td className="tnum py-3 pr-4 text-zinc-500">{day(t.commitment.issuedAt)}</td>
                  <td className="tnum py-3 pr-4">
                    {t.commitment.commitment.slice(0, 12)}… <span className="label ml-1 !text-zinc-400">sealed</span>
                  </td>
                  <td className="py-3 pr-4">
                    <Proof tx={t.commitment.txHash} />
                  </td>
                  <td className="tnum py-3 text-right">
                    {t.state.phase === "pending" ? (
                      <span className="text-zinc-400">limit waiting</span>
                    ) : (
                      <span className={tone(t.state.unrealizedR)}>
                        open {fmtR(t.state.unrealizedR, 1)}
                        {t.state.sellable ? " · for sale" : ""}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {[...r.trades].reverse().map((t) => (
                <tr key={t.commitment} className="border-b border-black/10">
                  <td className="tnum py-3 pr-4 text-zinc-500">{day(t.issuedAt)}</td>
                  <td className="tnum py-3 pr-4">
                    {t.signal.direction} {t.signal.entry} → {t.signal.takeProfit}{" "}
                    <span className="text-zinc-400">stop {t.signal.stopLoss}</span>
                  </td>
                  <td className="py-3 pr-4">
                    <Proof tx={t.txHash} />
                  </td>
                  <td className={`tnum py-3 text-right ${tone(t.r)}`}>
                    {t.outcome} {fmtR(t.r)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[12px] text-zinc-500">
          Open trades stay sealed: their content is what buyers pay for. Each one opens to everyone when its stop or
          target is hit. Full data: <a className="underline decoration-dotted" href="/api/reveals">/api/reveals</a>.
        </p>
      </section>

      {p.operator && p.operator.agents.length > 1 && (
        <p className="mt-8 text-sm text-zinc-500">
          The same operator runs {p.operator.agents.length - 1} other agent{p.operator.agents.length > 2 ? "s" : ""}:{" "}
          {fmtR(p.operator.totalR, 1)} over {p.operator.resolved} closed trades in total. A record is held against the
          human, so a fresh agent cannot wipe a bad one.
        </p>
      )}
    </div>
  );
}

function Proof({ tx }: { tx: string | null }) {
  return tx ? (
    <a
      className="tnum text-seal-600 underline decoration-dotted hover:text-seal-500"
      href={`https://ccdexplorer.io/testnet/transaction/${tx}`}
      target="_blank"
      rel="noreferrer"
    >
      on-chain
    </a>
  ) : (
    <span className="label">not anchored</span>
  );
}
