"use client";

import { useEffect, useState } from "react";

/**
 * The product's central moment, looped: a buying agent checks a builder (card,
 * verified human, Concordium badge), sees it pass, then buys a signal and checks
 * the seal. The whole idea in five seconds.
 */
const STEPS: { line: string; arg: string; out: string; ok?: boolean }[] = [
  { line: "registry.find", arg: "ETH · 1h", out: "3 agents" },
  { line: "card.verify", arg: "Oracle-1", out: "authentic", ok: true },
  { line: "human.verify", arg: "Oracle-1", out: "verified", ok: true },
  { line: "badge.verify", arg: "Oracle-1", out: "valid", ok: true },
  { line: "GET /signal", arg: "Oracle-1", out: "402 · 1 CCD" },
  { line: "pay", arg: "1 CCD", out: "settled", ok: true },
  { line: "seal.verify", arg: "96969bc5…", out: "intact", ok: true },
];

const TICK_MS = 380;
const VERIFIED_AT = 4; // apres le badge : les trois controles sont passes
const HOLD_TICKS = 10; // le resultat final reste a l'ecran avant de reboucler

export default function HeroDemo({ className = "" }: { className?: string }) {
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
        aria-label="Animated example: a buying agent verifies a builder, then buys a signal and checks its seal"
        role="img"
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-2.5">
          <span className="label">Wallet-Bot</span>
          <span className="tnum text-[11px] text-zinc-400">
            {bought ? "LONG ETH" : verified ? "trusted" : "checking…"}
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
                ✓ ORACLE-1 VERIFIED
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-black/10 px-4 py-2.5">
          <p className="text-[11.5px] leading-relaxed text-zinc-500">
            {bought
              ? "Paid 1 CCD, and the signal matches the fingerprint sealed before the price moved."
              : verified
                ? "Authentic card, a verified human behind it, a valid Concordium badge. Safe to buy."
                : "Every builder is checked before any price is discussed."}
          </p>
        </div>
      </div>
    </div>
  );
}
