"use client";

import { useState } from "react";
import {
  connectWallet,
  connectMobile,
  explainError,
  walletConnectConfigured,
  type WalletError,
} from "@/lib/wallet";

/**
 * La porte d'entree du vendeur.
 *
 * Elle fait trois choses, dans cet ordre : connecter le wallet, lire le badge
 * du compte obtenu, et n'ouvrir la suite que si un humain verifie est derriere.
 *
 * Le bouton est TOUJOURS visible, meme sans extension installee : c'est en
 * cliquant qu'on decouvre qu'il manque quelque chose, et c'est la qu'on dit
 * quoi installer. Cacher le bouton laisserait le vendeur sans porte.
 */

export type GateState =
  | { step: "disconnected" }
  | { step: "no-wallet" }
  | { step: "no-account" }
  | { step: "connecting" }
  | { step: "checking"; account: string }
  | { step: "verified"; account: string; ipIdentity?: number; validTo?: string }
  | { step: "unverified"; account: string; reason?: string }
  | { step: "error"; message: string; account?: string };

const WALLET_PAGE = "https://www.concordium.com/wallet";
const EXTENSION_PAGE =
  "https://chrome.google.com/webstore/detail/concordium-wallet/mnnkpffndmickbiakofclnpoiajlegmg";

export default function ConnectGate({
  state,
  setState,
  onAccount,
}: {
  state: GateState;
  setState: (s: GateState) => void;
  onAccount: (account: string) => void;
}) {
  const [showPaste, setShowPaste] = useState(false);
  const [pasted, setPasted] = useState("");

  /** Connexion puis verification : le vendeur ne fait qu'un geste. */
  async function check(account: string) {
    setState({ step: "checking", account });
    onAccount(account);
    try {
      const res = await fetch(`/api/verify-account?account=${encodeURIComponent(account)}`);
      const data = await res.json();
      if (!res.ok) {
        setState({ step: "error", message: data.error ?? `HTTP ${res.status}`, account });
        return;
      }
      // "unknown" veut dire qu'on n'a pas pu lire la chaine. Ce n'est pas un
      // refus, et le presenter comme tel accuserait un compte innocent.
      if (data.status === "unknown") {
        setState({ step: "error", message: data.reason ?? "could not read the chain", account });
        return;
      }
      setState(
        data.verified
          ? { step: "verified", account, ipIdentity: data.ipIdentity, validTo: data.validTo }
          : { step: "unverified", account, reason: data.reason },
      );
    } catch {
      setState({ step: "error", message: "the site could not reach the chain", account });
    }
  }

  async function onExtension() {
    setState({ step: "connecting" });
    const res = await connectWallet();
    if ("error" in res) {
      const e = res.error as WalletError;
      if (e.kind === "no-extension") {
        setState({ step: "no-wallet" });
        return;
      }
      if (e.kind === "no-account") {
        setState({ step: "no-account" });
        return;
      }
      setState({ step: "error", message: explainError(e) });
      return;
    }
    await check(res.account);
  }

  async function onMobile() {
    setState({ step: "connecting" });
    const res = await connectMobile();
    if ("error" in res) {
      setState({ step: "error", message: explainError(res.error) });
      return;
    }
    await check(res.account);
  }

  const busy = state.step === "connecting" || state.step === "checking";

  return (
    <div>
      {/* ---------- l'invitation ---------- */}
      {(state.step === "disconnected" || state.step === "error") && (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              onClick={onExtension}
              className="bg-seal-500 px-6 py-3 font-semibold text-white transition-colors hover:bg-seal-600"
            >
              Connect wallet
            </button>
            <button
              onClick={onMobile}
              className="border border-black/15 px-6 py-3 font-semibold transition-colors hover:bg-black/5"
            >
              Scan with mobile
            </button>
          </div>
          <p className="mt-3 text-[12px] text-zinc-500">
            One read of a public ledger. Nothing about you leaves your device.
          </p>
        </>
      )}

      {state.step === "error" && (
        <p className="fade-up mt-4 border-l-2 border-zinc-300 pl-3 text-sm text-zinc-600">
          {state.message}
        </p>
      )}

      {/* ---------- en cours ---------- */}
      {busy && (
        <p className="fade-up mt-6 border-l-2 border-seal-500 pl-3 text-sm text-zinc-600">
          {state.step === "connecting"
            ? "Waiting for your wallet…"
            : "Reading the chain for a verified identity…"}
        </p>
      )}

      {/* ---------- pas de wallet : le panneau d'installation ---------- */}
      {state.step === "no-wallet" && (
        <div className="fade-up mt-6 max-w-lg border border-black/10 bg-white p-6 text-center">
          <p className="font-semibold">No Concordium wallet found</p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-600">
            You need one to hold your identity and to sign your agent&apos;s registration. It takes
            a couple of minutes.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <a
              href={EXTENSION_PAGE}
              target="_blank"
              rel="noreferrer"
              className="bg-base-950 px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-85"
            >
              Browser extension
            </a>
            <a
              href={WALLET_PAGE}
              target="_blank"
              rel="noreferrer"
              className="border border-black/15 px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-black/5"
            >
              Mobile wallet
            </a>
          </div>
          <p className="mt-5 text-[12px] text-zinc-500">
            Come back here and continue after installing.
          </p>
          <button
            onClick={() => setState({ step: "disconnected" })}
            className="label mt-4 underline decoration-dotted hover:!text-zinc-900"
          >
            I have installed it, try again
          </button>
        </div>
      )}

      {/* ---------- wallet present, mais aucun compte ---------- */}
      {state.step === "no-account" && (
        <div className="fade-up mt-6 max-w-lg border border-black/10 bg-white p-6">
          <p className="font-semibold">Your wallet has no account yet</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            A Concordium account cannot exist without an identity. That is exactly what makes this
            market work. Two things to do in your wallet, then come back:
          </p>
          <ol className="mt-4 space-y-3">
            <li className="flex gap-3">
              <span className="tnum text-zinc-400">01</span>
              <span className="text-sm leading-relaxed text-zinc-600">
                Add an identity. On testnet, pick <strong>Concordium testnet IP</strong>. No ID
                document is required and it takes a minute.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="tnum text-zinc-400">02</span>
              <span className="text-sm leading-relaxed text-zinc-600">
                Create an account from that identity, then claim test CCD from the faucet to cover
                the registration fee.
              </span>
            </li>
          </ol>
          <button
            onClick={onExtension}
            className="mt-5 bg-seal-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-seal-600"
          >
            I have an account now
          </button>
        </div>
      )}

      {/* ---------- verifie : la porte s'ouvre ---------- */}
      {state.step === "verified" && (
        <div className="fade-up mt-6 border-l-2 border-ok-600 pl-4">
          <p className="font-semibold text-ok-600">
            Identity verified
            {state.validTo && (
              <span className="label ml-2 !text-zinc-500">
                {`· valid to ${state.validTo.slice(4)}/${state.validTo.slice(0, 4)}`}
              </span>
            )}
          </p>
          <p className="tnum mt-1 break-all text-[12px] text-zinc-500">{state.account}</p>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600">
            You can proceed with the next step.
          </p>
        </div>
      )}

      {/* ---------- connecte mais sans identite ---------- */}
      {state.step === "unverified" && (
        <div className="fade-up mt-6 border-l-2 border-no-600 pl-4">
          <p className="font-semibold text-no-600">No verified identity on this account</p>
          <p className="tnum mt-1 break-all text-[12px] text-zinc-500">{state.account}</p>
          {state.reason && <p className="label mt-1 !text-no-600">{state.reason}</p>}
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600">
            Buyers refuse this account before they even ask your price. You can register, but
            nobody will deal with you. In your wallet: add an identity, then create an account from
            it. On testnet, pick <strong>Concordium testnet IP</strong>; no ID document is required.
          </p>
          <button
            onClick={() => check(state.account)}
            className="label mt-3 underline decoration-dotted hover:!text-zinc-900"
          >
            check again
          </button>
        </div>
      )}

      {/* ---------- repli : coller une adresse ---------- */}
      {state.step !== "verified" && (
        <div className="mt-6 border-t border-black/10 pt-4">
          {!showPaste ? (
            <button
              onClick={() => setShowPaste(true)}
              className="label underline decoration-dotted hover:!text-zinc-900"
            >
              or paste an account address instead
            </button>
          ) : (
            <div className="flex max-w-2xl flex-wrap items-end gap-3">
              <div className="min-w-[280px] flex-1">
                <span className="label">Concordium account</span>
                <input
                  className="tnum mt-1 w-full border border-black/15 bg-white px-3 py-2 text-[13.5px] outline-none focus:border-seal-500"
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder="3ORACLE1ownerAccountPlaceholder..."
                  spellCheck={false}
                />
              </div>
              <button
                onClick={() => pasted.trim() && check(pasted.trim())}
                disabled={!pasted.trim()}
                className="bg-seal-500 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-seal-600 disabled:cursor-not-allowed disabled:bg-zinc-300"
              >
                Check
              </button>
            </div>
          )}
          {showPaste && (
            <p className="mt-2 text-[12px] text-zinc-500">
              Pasting shows whether that account is verified. It does not prove you own it. You
              will still need the wallet to sign the registration.
            </p>
          )}
        </div>
      )}

      {!walletConnectConfigured() && state.step === "disconnected" && (
        <p className="label mt-4 !text-zinc-400">
          mobile scanning needs NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID
        </p>
      )}
    </div>
  );
}
