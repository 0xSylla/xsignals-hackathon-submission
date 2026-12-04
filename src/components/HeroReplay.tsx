"use client";

import { useEffect, useState } from "react";

/**
 * The product's central moment, looped: a replay of a real purchase on Concordium
 * testnet (4 Dec 2026). A buying agent checks ETH EMA Cross (card, verified human,
 * Concordium badge), pays 1 CCD over x402, then checks the seal. Both transactions
 * are linked below the card.
 */
const PAYMENT_TX = "83a27a297915af6c3c2e29c6ba83b3c519b80f5a52ebde4f63e5b80083a33a24";
const SEAL_TX = "afb6cb4d68c2d059ffb802f3b8d413bd64a8d16c5490841917169cb81e307e4a";
const EXPLORER = "https://ccdexplorer.io/testnet/transaction/";
const STEPS: { line: string; arg: string; out: string; ok?: boolean }[] = [
  { line: "registry.find", arg: "ETH · 1h", out: "2 agents" },
  { line: "card.verify", arg: "ETH EMA Cross", out: "authentic", ok: true },
  { line: "human.verify", arg: "ETH EMA Cross", out: "verified", ok: true },
  { line: "badge.verify", arg: "agent #1752", out: "valid", ok: true },
  { line: "GET /signal", arg: "ETH EMA Cross", out: "402 · 1 CCD" },
  { line: "pay", arg: "1 CCD · 83a27a29…", out: "settled", ok: true },
  { line: "seal.verify", arg: "c92f7c20…", out: "intact", ok: true },
];

const TICK_MS = 380;
const VERIFIED_AT = 4; // apres le badge : les trois controles sont passes
const HOLD_TICKS = 10; // le resultat final reste a l'ecran avant de reboucler

export default function HeroReplay({ className = "" }: { className?: string }) {
  const [tick, setTick] = useState(1);

  useEffect(() => {
    // Moins de mouvement demande : pas de boucle, le resultat final, immobile.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTick(STEPS.length + 1);
      return;
    }
    const id = setInterval(
      () => setTick((t) => (t >= STEPS.length + HOLD_TICKS ? 1 : t + 1)),
      TICK_MS,
    );
    return () => clearInterval(id);
  }, []);

  const shown = Math.min(tick, STEPS.length);
  const verified = tick > VERIFIED_AT;
  const bought = tick > STEPS.length;

  return (
    <div className={className}>
      <div
        className="overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-12px_rgb(0_0_0/0.12)]"
        aria-label="Replay of a real purchase on Concordium testnet: a buying agent verifies ETH EMA Cross, pays 1 CCD over x402, then checks the seal"
        role="img"
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-2.5">
          <span className="label">Buyer agent · real purchase, testnet</span>
          <span className="tnum text-[11px] text-zinc-400">
            {bought ? "SHORT ETH" : verified ? "trusted" : "checking…"}
          </span>
        </div>

        <div className="px-4 py-4">
          {/* hauteur figee : la carte ne doit pas sauter pendant la boucle */}
          <div className="h-[206px] space-y-1.5">
            {STEPS.slice(0, shown).map((s, i) => (
              <div key={s.line + s.arg} className="fade-up flex items-baseline gap-2 text-[12.5px]">
                <span className="tnum text-zinc-400">{String(i + 1).padStart(2, "0")}</span>
                <span className="tnum whitespace-nowrap text-zinc-900">{s.line}</span>
                <span className="tnum truncate text-zinc-400">{s.arg}</span>
                <span className="ml-auto" />
                <span
                  className={`tnum shrink-0 ${
                    s.ok === true
                      ? "text-ok-600"
                      : s.ok === false
                        ? "text-no-600 font-semibold"
                        : "text-zinc-500"
                  }`}
                >
                  {s.out}
                </span>
              </div>
            ))}
          </div>

          {/* le verdict, sous la liste : il ne recouvre jamais une ligne */}
          <div className="h-[34px] border-t border-black/10 pt-2.5">
            {verified && (
              <span className="stamp inline-block rounded-sm border-2 border-ok-600 px-2.5 py-0.5 text-[11.5px] font-bold tracking-widest text-ok-600">
                ✓ ETH EMA CROSS VERIFIED
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-black/10 px-4 py-2.5">
          <p className="text-[11.5px] leading-relaxed text-zinc-500">
            {bought
              ? "Paid 1 CCD on Concordium testnet, and the signal matches the fingerprint sealed before the price moved."
              : verified
                ? "Authentic card, a verified human behind it, a valid Concordium badge. Safe to buy."
                : "Every builder is checked before any price is discussed."}
          </p>
        </div>
      </div>
      <p className="tnum mt-2 text-[11px] text-zinc-400">
        On chain:{" "}
        <a className="underline decoration-dotted hover:text-zinc-700" href={EXPLORER + PAYMENT_TX} target="_blank" rel="noreferrer">
          the payment
        </a>{" "}
        ·{" "}
        <a className="underline decoration-dotted hover:text-zinc-700" href={EXPLORER + SEAL_TX} target="_blank" rel="noreferrer">
          the seal
        </a>
      </p>
    </div>
  );
}
