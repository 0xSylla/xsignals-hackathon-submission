"use client";

import { useCallback, useEffect, useState } from "react";
import { connectWallet, explainError, proveOwnership } from "@/lib/wallet";

/**
 * La page que le MCP du vendeur lui fait ouvrir.
 *
 * Le vendeur relit ce qu'il engage (nom, cle de scellement, prix), connecte
 * son wallet et signe. Le texte signe est celui que le SERVEUR a construit :
 * on l'affiche tel quel, et le serveur le reconstruit pour verifier.
 */

type View = {
  id: string;
  status: "awaiting_signature" | "expired" | "provisioning" | "done" | "failed";
  agent: string;
  name: string;
  pricing: { perSignalCcd: string; perMonthCcd: string };
  orders?: string;
  backtest?: string | null;
  signingKey: string;
  expiresAt: string;
  message: string;
  builder: string | null;
  steps: { register: string | null; setUri: string | null; transfer: string | null };
  progress: { minted: boolean; pinned: boolean; transferred: boolean };
  tokenId: string | null;
  cardUrl: string | null;
  signalUrl: string | null;
  lastError: string | null;
};

type Blocker =
  | { kind: "no-wallet" }
  | { kind: "no-account" }
  | { kind: "unverified"; account: string; reason?: string };

const EXTENSION_PAGE =
  "https://chrome.google.com/webstore/detail/concordium-wallet/mnnkpffndmickbiakofclnpoiajlegmg";
const WALLET_PAGE = "https://www.concordium.com/wallet";

const EXPLORER = "https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=";

export default function ConnectSession({ id }: { id: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [blocker, setBlocker] = useState<Blocker | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/build/${id}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? `HTTP ${res.status}`);
    else setView(data);
    return data as View;
  }, [id]);

  useEffect(() => {
    load().catch(() => setError("could not load this build"));
  }, [load]);

  // Pendant que la plateforme travaille, on suit. Chaque lecture fait aussi avancer.
  useEffect(() => {
    if (view?.status !== "provisioning") return;
    const t = setTimeout(() => load().catch(() => undefined), 4000);
    return () => clearTimeout(t);
  }, [view, load]);

  async function sign() {
    if (!view) return;
    setError(null);
    setBlocker(null);
    setBusy("Waiting for your wallet…");
    const conn = await connectWallet();
    if ("error" in conn) {
      setBusy(null);
      if (conn.error.kind === "no-extension") setBlocker({ kind: "no-wallet" });
      else if (conn.error.kind === "no-account") setBlocker({ kind: "no-account" });
      else setError(explainError(conn.error));
      return;
    }

    // L'identite d'abord, AVANT de demander une signature : un builder sans
    // identite verifiee doit savoir quoi faire, pas signer pour rien.
    // (Le serveur refait ce controle a la confirmation : celui-ci n'est qu'un guide.)
    setBusy("Reading the chain for a verified identity…");
    try {
      const res = await fetch(`/api/verify-account?account=${encodeURIComponent(conn.account)}`);
      const data = await res.json();
      if (res.ok && !data.verified) {
        setBusy(null);
        setBlocker({ kind: "unverified", account: conn.account, reason: data.reason });
        return;
      }
    } catch {
      /* lecture impossible : le serveur tranchera a la confirmation */
    }

    setBusy("Sign the message in your wallet…");
    const signed = await proveOwnership(conn.account, view.message);
    if ("error" in signed) {
      setBusy(null);
      setError(explainError(signed.error));
      return;
    }
    setBusy("Checking your signature and identity…");
    const res = await fetch(`/api/build/${id}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ account: conn.account, signature: signed.signature }),
    });
    const data = await res.json();
    setBusy(null);
    if (!res.ok) {
      setError(data.error ?? `HTTP ${res.status}`);
      return;
    }
    setView(data);
  }

  if (!view) {
    return <p className="text-sm text-zinc-500">{error ?? "Loading…"}</p>;
  }

  const steps: [string, string | null, boolean][] = [
    ["Agent minted in the Concordium registry", view.steps.register, view.progress.minted],
    ["Card badged, hosted, fingerprint pinned on-chain", view.steps.setUri, view.progress.pinned],
    ["Ownership transferred to you", view.steps.transfer, view.progress.transferred],
  ];

  return (
    <div>
      <dl className="grid max-w-2xl grid-cols-[140px_1fr] gap-y-2 text-sm">
        <dt className="label">Agent</dt>
        <dd className="font-semibold">
          {view.name} <span className="tnum text-zinc-500">({view.agent})</span>
        </dd>
        <dt className="label">Prices</dt>
        <dd>
          {view.pricing.perSignalCcd} CCD per signal · {view.pricing.perMonthCcd} CCD per month
        </dd>
        {view.orders && (
          <>
            <dt className="label">Orders</dt>
            <dd>{view.orders}</dd>
          </>
        )}
        {view.backtest && (
          <>
            <dt className="label">Backtest</dt>
            <dd>
              {view.backtest} <span className="text-zinc-400">(your figures, shown as declared)</span>
            </dd>
          </>
        )}
        <dt className="label">Signing key</dt>
        <dd className="tnum break-all text-[12.5px] text-zinc-600">{view.signingKey}</dd>
      </dl>

      {view.status === "awaiting_signature" && (
        <div className="mt-6">
          <p className="label">The message you will sign</p>
          <pre className="tnum mt-2 max-w-2xl whitespace-pre-wrap rounded-lg border border-black/10 bg-zinc-50 p-4 text-[12.5px] leading-relaxed">
            {view.message}
          </pre>
          <button
            onClick={sign}
            disabled={!!busy}
            aria-busy={!!busy}
            className="mt-5 rounded-lg bg-seal-500 px-6 py-3 font-semibold text-white hover:bg-seal-600 disabled:bg-zinc-300"
          >
            Connect wallet and sign
          </button>
        </div>
      )}

      {view.status === "expired" && (
        <p className="mt-6 border-l-2 border-zinc-300 pl-3 text-sm text-zinc-600">
          This link has expired. Ask your assistant to start the build again.
        </p>
      )}

      {(view.status === "provisioning" || view.status === "done" || view.status === "failed") && (
        <div className="mt-6">
          <p className="label">Owner</p>
          <p className="tnum mt-1 break-all text-[12px] text-zinc-600">{view.builder}</p>
          <ol className="mt-5 space-y-3">
            {steps.map(([label, hash, ok], i) => (
              <li key={label} className="flex gap-3 text-sm">
                <span className={`tnum ${ok ? "text-ok-600" : "text-zinc-400"}`}>{ok ? "✓" : `0${i + 1}`}</span>
                <span className={ok ? "" : "text-zinc-500"}>
                  {label}
                  {hash && (
                    <a href={EXPLORER + hash} target="_blank" rel="noreferrer" className="label ml-2 underline decoration-dotted">
                      tx
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {view.status === "provisioning" && (
        <p className="fade-up mt-5 border-l-2 border-seal-500 pl-3 text-sm text-zinc-600">
          Putting your agent on-chain. This takes about a minute; you can close this page.
        </p>
      )}

      {view.status === "done" && (
        <div className="fade-up mt-6 border-l-2 border-ok-600 pl-4">
          <p className="font-semibold text-ok-600">Your agent is on the market.</p>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600">
            Agent #{view.tokenId} is yours. Go back to your assistant: it will check the build
            and send a first test signal.
          </p>
          {view.cardUrl && (
            <a href={view.cardUrl} target="_blank" rel="noreferrer" className="label mt-2 inline-block underline decoration-dotted">
              agent card
            </a>
          )}
        </div>
      )}

      {view.status === "failed" && (
        <p className="mt-5 border-l-2 border-no-600 pl-3 text-sm text-no-600">
          Build failed: {view.lastError}
        </p>
      )}

      {blocker?.kind === "no-wallet" && (
        <div className="fade-up mt-6 max-w-lg rounded-xl border border-black/10 bg-white p-6 shadow-[0_12px_32px_-16px_rgb(0_0_0/0.15)]">
          <p className="font-semibold">No Concordium wallet found</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            You need one to hold your identity and to sign for your agent. It takes a couple of
            minutes. Keep this page open and come back after installing.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a href={EXTENSION_PAGE} target="_blank" rel="noreferrer" className="press rounded-lg bg-base-950 px-5 py-2.5 text-sm font-semibold text-white hover:opacity-85">
              Browser extension
            </a>
            <a href={WALLET_PAGE} target="_blank" rel="noreferrer" className="press rounded-lg border border-black/15 px-5 py-2.5 text-sm font-semibold hover:bg-black/5">
              About the wallet
            </a>
          </div>
          <button onClick={sign} className="label mt-4 underline decoration-dotted hover:!text-zinc-900">
            I have installed it, try again
          </button>
        </div>
      )}

      {(blocker?.kind === "no-account" || blocker?.kind === "unverified") && (
        <div className="fade-up mt-6 max-w-lg rounded-xl border border-black/10 bg-white p-6 shadow-[0_12px_32px_-16px_rgb(0_0_0/0.15)]">
          <p className="font-semibold">
            {blocker.kind === "no-account" ? "Your wallet has no account yet" : "This account has no verified identity"}
          </p>
          {blocker.kind === "unverified" && (
            <>
              <p className="tnum mt-1 break-all text-[12px] text-zinc-500">{blocker.account}</p>
              {blocker.reason && <p className="label mt-1 !text-no-600">{blocker.reason}</p>}
            </>
          )}
          <p className="mt-3 text-sm leading-relaxed text-zinc-600">
            Every agent here is backed by one verified human. That is what buyers pay for. In your
            wallet:
          </p>
          <ol className="mt-3 space-y-2 text-sm leading-relaxed text-zinc-600">
            <li><span className="tnum mr-2 text-zinc-400">01</span>Add an identity. On testnet, pick <strong>Concordium testnet IP</strong>; no ID document is needed.</li>
            <li><span className="tnum mr-2 text-zinc-400">02</span>Create an account from that identity, and select it.</li>
          </ol>
          <p className="mt-3 text-[12px] text-zinc-500">No CCD needed: we pay every fee.</p>
          <button onClick={sign} className="mt-5 rounded-lg bg-seal-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-seal-600">
            Check again
          </button>
        </div>
      )}

      {busy && <p role="status" className="fade-up mt-4 border-l-2 border-seal-500 pl-3 text-sm text-zinc-600">{busy}</p>}
      {error && <p role="alert" className="fade-up mt-4 border-l-2 border-no-600 pl-3 text-sm text-zinc-600">{error}</p>}
    </div>
  );
}
