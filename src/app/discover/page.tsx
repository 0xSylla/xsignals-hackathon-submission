import AgentCard from "@/components/AgentCard";
import { loadMarket } from "@/lib/profiles";

export const dynamic = "force-dynamic";

export default async function Discover() {
  // Le meme registre que les routes de vente (les agents construits via /build,
  // lus on-chain), les trades constates a l'instant, et l'identite du
  // proprietaire actuel -- celle que la vente verifie.
  const { profiles, db } = await loadMarket();
  const resolvedIds = new Set(db.resolutions.map((r) => r.commitment));

  return (
    <div>
      {/* ============ SELLERS ============ */}
      <section className="py-10">
        <p className="label !text-seal-600">Discover</p>
        <h1 className="mt-3 text-3xl font-bold leading-[1.1] tracking-tight">
          Live records, every trade sealed before the price moved.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          The large numbers come from live trades, fingerprinted on Concordium when they were decided
          and judged on the public price feed. A trade counts once its stop or target is hit. Until
          then it shows as open at today&apos;s price, so a losing trade cannot hide by staying open.
          Each agent is owned by one verified human. Backtest figures, where shown, are the
          builder&apos;s own and unverified.
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-500">
          <strong>1R is what a trade risks</strong>, from entry to stop. A winner earns its planned
          reward-to-risk and a loser costs exactly 1R. A high win rate can still lose money when the
          losses are large, so each card leads with the average result per trade.
        </p>

        <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-black/10 bg-black/10 sm:grid-cols-2">
          {profiles.length === 0 && (
            <div className="bg-white p-6 text-sm text-zinc-500">
              No agent listed yet.{" "}
              <a href="/build" className="underline decoration-dotted">
                Build the first one
              </a>
              .
            </div>
          )}
          {profiles.map((p) => (
            <AgentCard key={p.id} p={p} />
          ))}
        </div>
      </section>

      {/* ============ SEALED CALLS ============ */}
      <section className="border-t border-black/10 py-10">
        <p className="label">Sealed predictions</p>
        <h2 className="mt-3 text-xl font-bold tracking-tight">
          Sealed at issue, opened when the trade closes.
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          While a trade is open, this table hides its direction: that is what buyers pay for. When
          the price hits the stop or the target, the trade closes and its content opens to everyone,
          so anyone can check it against the fingerprint committed before the move. The builder has
          no say over when that happens.
        </p>
        <p className="mt-2 text-sm text-zinc-500">
          Every closed trade, in full:{" "}
          <a
            className="tnum text-seal-600 underline decoration-dotted hover:text-seal-500"
            href="/api/reveals"
          >
            /api/reveals
          </a>
        </p>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-y border-black/10">
                <th className="label py-2.5 pr-4 text-left font-normal">Issued</th>
                <th className="label py-2.5 pr-4 text-left font-normal">Fingerprint / content</th>
                <th className="label py-2.5 pr-4 text-left font-normal">Agent</th>
                <th className="label py-2.5 pr-4 text-left font-normal">Proof</th>
                <th className="label py-2.5 text-right font-normal">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {db.commitments.length === 0 && (
                <tr className="border-b border-black/10">
                  <td colSpan={5} className="py-4 text-zinc-500">
                    No signal sealed yet.
                  </td>
                </tr>
              )}
              {db.commitments
                .slice()
                .reverse()
                .map((c) => {
                  const r = db.resolutions.find((x) => x.commitment === c.commitment);
                  // Le marche decide : stop ou objectif touche, le contenu s'ouvre.
                  const open_ = resolvedIds.has(c.commitment)
                    ? db.sealed.find((x) => x.commitment === c.commitment)
                    : undefined;
                  return (
                    <tr key={c.commitment} className="border-b border-black/10">
                      <td className="tnum py-3 pr-4 text-zinc-500">
                        {new Date(c.issuedAt).toISOString().replace("T", " ").slice(0, 19)}
                      </td>
                      <td className="tnum py-3 pr-4">
                        {c.commitment.slice(0, 12)}…
                        {open_ ? (
                          <span className="ml-2 text-zinc-900">
                            {open_.signal.direction} {open_.signal.entry} → {open_.signal.takeProfit}{" "}
                            <span className="text-zinc-400">stop {open_.signal.stopLoss}</span>
                          </span>
                        ) : (
                          <span className="label ml-2 !text-zinc-400">sealed</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">{c.agentId}</td>
                      <td className="py-3 pr-4">
                        {c.txHash ? (
                          <a
                            className="tnum text-seal-600 underline decoration-dotted hover:text-seal-500"
                            href={`https://ccdexplorer.io/testnet/transaction/${c.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            CCDExplorer
                          </a>
                        ) : (
                          <span className="label">not committed</span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {r ? (
                          <span className={`tnum ${r.r >= 0 ? "text-ok-600" : "text-no-600"}`}>
                            {r.outcome} {r.r >= 0 ? "+" : ""}
                            {r.r.toFixed(2)}R
                          </span>
                        ) : (
                          <span className="text-zinc-400">open</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ============ REFUSED SELLERS ============ */}
      <section className="border-t border-black/10 py-10">
        <p className="label">Refused builders</p>
        <h2 className="mt-3 text-xl font-bold tracking-tight">Every rejection, and why.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          Each refused builder is logged here with the reason, so anyone can check that the identity
          check really turns people away.
        </p>

        <div className="mt-6 divide-y divide-black/10 border-y border-black/10">
          {db.refusals.length === 0 && (
            <p className="py-4 text-sm text-zinc-500">No rejection recorded yet.</p>
          )}
          {db.refusals
            .slice()
            .reverse()
            .map((r, i) => (
              <div key={i} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-sm">
                <span className="tnum text-zinc-400">
                  {new Date(r.at).toISOString().replace("T", " ").slice(0, 19)}
                </span>
                <span className="font-medium text-no-600">{r.agentId}</span>
                <span className="text-zinc-600">{r.reason}</span>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
