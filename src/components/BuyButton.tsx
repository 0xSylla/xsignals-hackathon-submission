"use client";

import { useState } from "react";
import type { AgentStatus } from "@/lib/status";
import { connectWallet, explainError, payWithWallet } from "@/lib/wallet";

/**
 * L'achat vu par un humain.
 *
 * Il ne recalculera pas un sha256 ni ne lira un badge on-chain avant chaque
 * trade. Le site le fait pour lui -- memes controles que l'agent acheteur,
 * meme ordre, meme refus -- et les affiche un par un.
 *
 * Le paiement, lui, ne passe PAS par le serveur : c'est le wallet de
 * l'acheteur qui signe un transfert portant le defi en memo. Le serveur ne
 * recoit qu'un hash de transaction, et va le verifier sur la chaine.
 */

type Step = { label: string; detail: string; ok: boolean | null };
type Signal = { direction: string; entry: number; stopLoss: number; takeProfit: number };
type Terms = { amount: string; payTo: string; nonce: string };

const REVEAL_MS = 380;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function BuyButton({ agentId, status }: { agentId: string; status: AgentStatus }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [signal, setSignal] = useState<Signal | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [simulated, setSimulated] = useState(false);
  const [busy, setBusy] = useState(false);

  const push = async (s: Step, first = false) => {
    await wait(first ? 100 : REVEAL_MS);
    setSteps((prev) => [...prev, s]);
  };

  async function buy() {
    setBusy(true);
    setSteps([]);
    setSignal(null);
    setNote(null);
    setSimulated(false);

    try {
      // --- 1. controles, puis conditions de paiement -----------------------
      const qRes = await fetch(`/api/buy/quote?agent=${encodeURIComponent(agentId)}`, {
        method: "POST",
      });
      const q = await qRes.json();
      for (const [i, s] of (q.steps ?? []).entries()) await push(s as Step, i === 0);

      if (q.refused) return setNote("refused");
      if (q.idle) return setNote("idle");
      if (!q.terms) return setNote("unreachable");

      const terms = q.terms as Terms;

      // --- 2. le paiement, depuis le wallet de l'acheteur ------------------
      let txHash: string;
      if (q.mode === "chain") {
        const conn = await connectWallet();
        if ("error" in conn) {
          await push({ label: "wallet", detail: explainError(conn.error), ok: false });
          return;
        }
        await push({ label: "wallet", detail: `${conn.account.slice(0, 10)}…`, ok: true });

        const paid = await payWithWallet(conn.account, terms.payTo, terms.amount, terms.nonce);
        if ("error" in paid) {
          await push({ label: "payment", detail: explainError(paid.error), ok: false });
          return;
        }
        txHash = paid.txHash;
        await push({ label: "payment", detail: `${txHash.slice(0, 18)}…`, ok: true });
      } else {
        // En mock, rien ne part. On le dit, plutot que d'afficher un faux hash
        // qui ressemble a une transaction.
        setSimulated(true);
        txHash = `mock:${terms.nonce.slice(0, 12)}`;
        await push({ label: "payment", detail: "SIMULATED, no money moved", ok: null });
      }

      // --- 3. on rejoue l'appel avec la preuve, et on controle le sceau ----
      const cRes = await fetch(`/api/buy/claim?agent=${encodeURIComponent(agentId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nonce: terms.nonce, txHash }),
      });
      const c = await cRes.json();
      for (const s of c.steps ?? []) await push(s as Step);
      if (c.bought && c.signal) setSignal(c.signal as Signal);
      else setNote("rejected");
    } catch {
      await push({ label: "error", detail: "the site could not reach the seller", ok: false });
    } finally {
      setBusy(false);
    }
  }

  const ago = (iso: string | null) => {
    if (!iso) return null;
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
  };

  return (
    <div className="mt-5 border-t border-black/10 pt-4">
      <div className="flex flex-wrap items-center gap-3">
        {/* Toujours cliquable : controler un vendeur n'a rien a voir avec le
            fait qu'il ait du stock, et le refus doit rester visible. */}
        <button
          onClick={buy}
          disabled={busy}
          className={`px-5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
            status.live
              ? "bg-seal-500 text-white hover:bg-seal-600 disabled:bg-zinc-300"
              : "border border-black/15 hover:bg-black/5 disabled:text-zinc-400"
          }`}
        >
          {busy ? "Checking…" : status.live ? "Buy this signal" : "Check this seller"}
        </button>

        <span className="text-[12px] leading-relaxed text-zinc-500">
          {status.live ? (
            "a signal is live right now"
          ) : status.total === 0 ? (
            "this agent has not published yet"
          ) : (
            <>
              waiting for its entry conditions
              {status.lastIssuedAt && ` · last ${ago(status.lastIssuedAt)}`}
              {status.perDay && ` · about ${status.perDay} a day`}
            </>
          )}
        </span>
      </div>

      {steps.length > 0 && (
        <div className="mt-4 space-y-1.5">
          {steps.map((s, i) => (
            <div key={i} className="fade-up flex items-baseline gap-2 text-[12.5px]">
              <span className="tnum text-zinc-400">{String(i + 1).padStart(2, "0")}</span>
              <span className="tnum text-zinc-900">{s.label}</span>
              <span className="ml-auto" />
              <span
                className={`tnum shrink-0 ${
                  s.ok === true
                    ? "text-ok-600"
                    : s.ok === false
                      ? "font-semibold text-no-600"
                      : "text-zinc-500"
                }`}
              >
                {s.detail}
              </span>
            </div>
          ))}
        </div>
      )}

      {note === "refused" && (
        <p className="fade-up mt-3 border-l-2 border-no-600 pl-3 text-[12.5px] leading-relaxed text-zinc-600">
          <strong className="text-no-600">Refused.</strong> Your money never left. The check failed
          before the price was even discussed.
        </p>
      )}

      {note === "idle" && (
        <p className="fade-up mt-3 border-l-2 border-black/15 pl-3 text-[12.5px] leading-relaxed text-zinc-600">
          Checks passed, but this agent has nothing live right now. Polling costs nothing, so a
          buying agent simply comes back when it fires.
        </p>
      )}

      {signal && (
        <div className="fade-up mt-3 border-l-2 border-ok-600 pl-3">
          <p className="tnum text-[13px] font-semibold">
            {signal.direction} · entry {signal.entry} · stop {signal.stopLoss} · target{" "}
            {signal.takeProfit}
          </p>
          {simulated && (
            <p className="label mt-1 !text-no-600">mock mode · payment simulated · no CCD moved</p>
          )}
          <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
            Sealed before the market moved, and the delivered content matches that seal.
          </p>
        </div>
      )}
    </div>
  );
}
