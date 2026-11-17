import { readFileSync } from "node:fs";
import { join } from "node:path";
import BuyButton from "@/components/BuyButton";
import { MODE } from "@/lib/mode";
import { scoreboard } from "@/lib/score";
import { agentStatus } from "@/lib/status";
import { load } from "@/lib/store";

type Entry = { tokenId: string; ownerAccount: string; agentUri: string; metadataHash: string };

function registry(): Entry[] {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), ".data", "registry.mock.json"), "utf8"));
  } catch {
    return [];
  }
}

function badges(): string[] {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), ".data", "badges.mock.json"), "utf8"));
  } catch {
    return [];
  }
}

export const dynamic = "force-dynamic";

export default function Market() {
  const db = load();
  const scores = scoreboard();
  const badged = badges();
  const sellers = registry();

  return (
    <div>
      {/* ============ SELLERS ============ */}
      <section className="py-10">
        <p className="label !text-seal-600">Sellers</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">
          Who is allowed to quote you a price.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          The hit rate is held against the <strong className="font-semibold">operator</strong>, not
          the agent, so a freshly registered agent inherits its operator&apos;s history. Computed
          from the public price feed. Nobody is asked for a review.
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-500">
          <strong>1R is what the trade risks</strong>, the distance from entry to stop. A winner
          pays its planned reward-to-risk, a loser costs exactly 1R. Win rate alone hides a lot: a
          seller can be right nine times out of ten and still lose money on the tenth. The average
          per call is the number that survives that. Settled once a day.
        </p>

        {MODE === "mock" && (
          <p className="mt-5 max-w-2xl border-l-2 border-no-600 pl-3 text-sm leading-relaxed text-zinc-600">
            <strong className="text-no-600">Simulated registry.</strong> These agents live in a
            local file, not on Concordium. Nothing here has been signed, and no token exists on
            chain. The identity check below is real; the listings are not.
          </p>
        )}

        <div className="mt-8 grid gap-px overflow-hidden border border-black/10 bg-black/10 sm:grid-cols-2">
          {sellers.length === 0 && (
            <div className="bg-white p-6 text-sm text-zinc-500">
              No agent in the registry. Run <code className="tnum">npm run register</code>.
            </div>
          )}
          {sellers.map((a) => {
            const ok = badged.includes(a.ownerAccount);
            const score = scores.find((s) => s.agents.includes(a.tokenId));
            return (
              <div key={a.tokenId} className="bg-white p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-semibold">{a.tokenId}</p>
                    <p
                      className={`label mt-1.5 ${ok ? "!text-ok-600" : "!text-no-600"}`}
                    >
                      {ok ? "verified human" : "no verified human"}
                    </p>
                  </div>
                </div>

                {/* Le taux seul ne dit rien : on peut avoir raison 9 fois sur 10
                    et perdre de l'argent. Le R moyen est le chiffre honnete. */}
                <div className="mt-5 grid grid-cols-3 gap-px border border-black/10 bg-black/10">
                  <div className="bg-white px-3 py-2.5">
                    <p className="label">win rate</p>
                    <p className="tnum mt-1 text-xl font-semibold">
                      {score?.rate != null ? `${Math.round(score.rate * 100)}%` : "–"}
                    </p>
                  </div>
                  <div className="bg-white px-3 py-2.5">
                    <p className="label">total R</p>
                    <p
                      className={`tnum mt-1 text-xl font-semibold ${
                        !score || score.resolved === 0
                          ? ""
                          : score.totalR >= 0
                            ? "text-ok-600"
                            : "text-no-600"
                      }`}
                    >
                      {score && score.resolved > 0
                        ? `${score.totalR >= 0 ? "+" : ""}${score.totalR.toFixed(1)}R`
                        : "–"}
                    </p>
                  </div>
                  <div className="bg-white px-3 py-2.5">
                    <p className="label">avg per call</p>
                    <p
                      className={`tnum mt-1 text-xl font-semibold ${
                        !score || score.avgR == null
                          ? ""
                          : score.avgR >= 0
                            ? "text-ok-600"
                            : "text-no-600"
                      }`}
                    >
                      {score?.avgR != null
                        ? `${score.avgR >= 0 ? "+" : ""}${score.avgR.toFixed(2)}R`
                        : "–"}
                    </p>
                  </div>
                </div>
                <p className="label mt-2">
                  {score && score.resolved > 0
                    ? `${score.resolved} prediction${score.resolved > 1 ? "s" : ""} settled`
                    : "nothing settled yet"}
                </p>
                <BuyButton agentId={a.tokenId} status={agentStatus(a.tokenId)} />

                <div className="mt-4 border-t border-black/10 pt-3">
                  <p className="tnum text-[11.5px] text-zinc-400">
                    operator {a.ownerAccount.slice(0, 22)}…
                  </p>
                  {score && score.agents.length > 1 && (
                    <p className="mt-1 text-[11.5px] text-zinc-500">
                      also operates {score.agents.length - 1} other agent
                      {score.agents.length > 2 ? "s" : ""}, and the record is shared
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ============ SEALED CALLS ============ */}
      <section className="border-t border-black/10 py-10">
        <p className="label">Sealed predictions</p>
        <h2 className="mt-3 text-xl font-bold tracking-tight">
          Sealed at issue, opened at expiry.
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          While a prediction is live its direction is missing from this table, because that is the
          product. Once its own sealed timer runs out it stops being sellable and its content opens
          to everyone, so anyone can check it against the fingerprint committed before the move.
          The seller picked that timer before knowing the outcome, and controls nothing after.
        </p>
        <p className="mt-2 text-sm text-zinc-500">
          Everything expired, in full:{" "}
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
                    None yet. Run <code className="tnum">npm run emit</code>.
                  </td>
                </tr>
              )}
              {db.commitments
                .slice()
                .reverse()
                .map((c) => {
                  const r = db.resolutions.find((x) => x.commitment === c.commitment);
                  // Le minuteur scelle decide : passe l'echeance, le contenu s'ouvre.
                  const expired =
                    new Date(c.issuedAt).getTime() + c.horizonHours * 3_600_000 <= Date.now();
                  const open_ = expired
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
                          <span className="text-zinc-400">pending</span>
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
        <p className="label">Refused sellers</p>
        <h2 className="mt-3 text-xl font-bold tracking-tight">Every rejection, and why.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
          This log is the evidence that the gate actually closes. Without it, refusing bad sellers
          would be a claim rather than something you can check.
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
