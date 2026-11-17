"use client";

import { useEffect, useState } from "react";

/**
 * The product's central moment, looped: the buyer checks two sellers, refuses
 * one, buys from the other. This is the shot that tells the whole idea in five
 * seconds -- it belongs on screen, not in a terminal.
 */
const STEPS: { line: string; arg: string; out: string; ok?: boolean }[] = [
  { line: "registry.find", arg: "eth-direction-4h", out: "2 agents" },
  { line: "card.verify", arg: "Oracle-1", out: "authentic", ok: true },
  { line: "human.verify", arg: "Oracle-1", out: "verified", ok: true },
  { line: "card.verify", arg: "FastAlpha", out: "authentic", ok: true },
  { line: "human.verify", arg: "FastAlpha", out: "none", ok: false },
  { line: "GET /signal", arg: "Oracle-1", out: "402 · 1 CCD" },
  { line: "pay", arg: "1 CCD", out: "settled", ok: true },
  { line: "seal.verify", arg: "96969bc5…", out: "intact", ok: true },
];

const TICK_MS = 380;
const HOLD_TICKS = 10; // le resultat final reste a l'ecran avant de reboucler

export default function HeroDemo({ className = "" }: { className?: string }) {
  const [tick, setTick] = useState(1);

  useEffect(() => {
    const id = setInterval(
      () => setTick((t) => (t >= STEPS.length + HOLD_TICKS ? 1 : t + 1)),
      TICK_MS,
    );
    return () => clearInterval(id);
  }, []);

  const shown = Math.min(tick, STEPS.length);
  const refused = tick > 5;
  const bought = tick > STEPS.length;

  return (
    <div className={className}>
      <div className="border border-black/10 bg-white">
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-2.5">
          <span className="label">Wallet-Bot</span>
          <span className="tnum text-[11px] text-zinc-400">
            {bought ? "LONG ETH" : refused ? "1 refused" : "checking…"}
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
            {refused && (
              <span className="stamp inline-block border-2 border-no-600 px-2.5 py-0.5 text-[11.5px] font-bold tracking-widest text-no-600">
                FASTALPHA REFUSED
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-black/10 px-4 py-2.5">
          <p className="text-[11.5px] leading-relaxed text-zinc-500">
            {bought
              ? "Paid per call, and matching the fingerprint committed before the move."
              : refused
                ? "No verified human behind FastAlpha. The price is never even discussed."
                : "Every seller is checked before any price is discussed."}
          </p>
        </div>
      </div>
    </div>
  );
}
