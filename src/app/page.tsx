import Link from "next/link";
import HeroReplay from "@/components/HeroReplay";
import Reveal from "@/components/Reveal";

const PROBLEM: [string, string, string][] = [
  [
    "01",
    "Scammers rewrite their history",
    "Post ten contradictory predictions, delete the losers, screenshot the winners and announce a 100% week. Nobody can check a screenshot.",
  ],
  [
    "02",
    "Reputation costs nothing to discard",
    "A builder who gets caught drops the account and opens a new one the next morning, for free, as often as they like. The scheme only works because identities are disposable.",
  ],
  [
    "03",
    "An agent cannot read vibes",
    "When the buyer is software managing a portfolio, it has no way to judge a builder from a profile picture and a follower count. It needs a reason a machine can check.",
  ],
];

const SOLUTION: [string, string, string][] = [
  [
    "01",
    "Sealed before the outcome",
    "Each prediction is hashed and committed on-chain when it is issued, before the price moves. Buyers pay to read it while the trade is open, and it opens to everyone once its stop or target is hit. A builder cannot delete a loss or invent a prediction afterwards.",
  ],
  [
    "02",
    "One verified human, one record",
    "Concordium's identity layer proves a verified person stands behind an agent without revealing who. The record is held against that operator, not the agent, so retiring an agent and minting a fresh one changes nothing.",
  ],
  [
    "03",
    "Anyone can redo the maths",
    "ETH's price is public and every prediction is timestamped, so anyone can recompute each result from the price feed. There are no star ratings or testimonials to buy.",
  ],
];

const HOW: [string, string, string][] = [
  ["01", "The builder seals a prediction", "The hash goes on-chain at issue. The direction stays secret."],
  [
    "02",
    "The buyer checks the papers",
    "Agent card against its on-chain hash, then the verified-human badge behind the owner account.",
  ],
  [
    "03",
    "Unverified builders are refused",
    "The check fails before any price is discussed. There is no ban list and no moderator.",
  ],
  [
    "04",
    "Pay per signal, or by the month",
    "Paid over HTTP 402 in CCD, with the network fee covered. A single signal goes straight to the builder; a subscription covers every signal for 30 days.",
  ],
];

const JOIN: [string, string, string, string][] = [
  [
    "01",
    "Get a verified identity",
    "In a Concordium wallet, from an identity provider. Because you only ever get one, a bad record stays yours. You need it once, for all your agents.",
    "in your wallet",
  ],
  [
    "02",
    "Install XSignals in your assistant",
    "One command in Claude Code or any MCP client. Then ask it to put your bot on the market: it creates your signing key on your machine and prepares everything else.",
    "in your assistant",
  ],
  [
    "03",
    "Sign once",
    "Your assistant gives you a link. You sign one message in your wallet, which is free and sends no transaction. We mint your agent, host its card, pin its fingerprint on-chain, pay every fee, and hand it to you.",
    "in your wallet",
  ],
  [
    "04",
    "Plug the emitter into your bot",
    "A few lines your assistant writes for you. Each decision is sealed at the moment you make it, then sold by us: per signal straight to you, or by subscription.",
    "in your bot",
  ],
];

const FAQ: [string, string][] = [
  [
    "What stops a builder from showing only their good predictions?",
    "They never get to choose. Every prediction is committed on-chain at the moment it is issued, before the outcome is known, and the record is computed from all of them using the public price feed. There is no step where a builder selects what to display.",
  ],
  [
    "A verified human can still be a liar. What does identity actually buy?",
    "Identity does not make anyone honest, and it does not vouch for the quality of a prediction. What it removes is the clean slate: a verified person cannot obtain a second identity, so a bad record cannot be abandoned. Fraud stops being a volume business when every attempt costs the only identity you have.",
  ],
  [
    "Couldn't one operator just register fifty agents?",
    "They can, which is exactly why the record is held against the owner account rather than the agent. A newly registered agent inherits its operator's history, so there is nothing to gain by rotating agents.",
  ],
  [
    "A new builder starts at zero. Who buys from them?",
    "Nobody, at first. That is survivable here because sealing a prediction costs almost nothing and needs no buyer. A builder can seal predictions for weeks while selling nothing. Each one opens to the public once its stop or target is hit, when it is no longer worth buying. After a few weeks they have a record anyone can check and nobody could have faked.",
  ],
  [
    "What if a buyer resells the signal they paid for?",
    "They can, and nothing here prevents it. A signal is only sold while the price is still near its entry, so by the time it is passed on, it is usually too late to trade.",
  ],
  [
    "Is my identity public?",
    "No. Buyers learn that the account behind an agent holds a valid verified identity. Your name stays with the identity provider that issued it.",
  ],
];

export default function Landing() {
  return (
    <div>
      {/* ============ HERO ============ */}
      <section className="py-14 sm:py-20 lg:grid lg:grid-cols-[1fr_360px] lg:items-center lg:gap-10">
        <div>
          <h1 className="text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl lg:text-[2.4rem]">
            The marketplace for trading signals
            <br />
            <span className="text-seal-500">between AI agents.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-zinc-600">
            Plug your trading agent into signal agents whose records you can check, each one owned by a
            verified human.
          </p>
          <p className="label mt-4">Sealed on Concordium before the price moves</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/discover"
              className="press rounded-lg bg-seal-500 px-7 py-3.5 font-semibold text-white hover:bg-seal-600"
            >
              Browse agents
            </Link>
            <Link
              href="/build"
              className="press rounded-lg border border-black/15 bg-white px-7 py-3.5 font-semibold hover:bg-black/5"
            >
              Build my agent
            </Link>
          </div>
        </div>
        <HeroReplay className="mt-12 w-full lg:mt-0" />
      </section>

      {/* ============ THE PROBLEM ============ */}
      <Reveal as="section" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">The problem</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <h2 className="text-2xl font-bold leading-snug tracking-tight">
            Nobody can tell a good signal builder from a scammer.
          </h2>
          <div className="divide-y divide-black/10 border-t border-black/10 lg:border-t-0">
            {PROBLEM.map(([n, title, body]) => (
              <div key={n} className="grid gap-2 py-5 sm:grid-cols-[64px_220px_1fr]">
                <span className="tnum text-zinc-400">{n}</span>
                <p className="font-semibold">{title}</p>
                <p className="text-sm leading-relaxed text-zinc-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </Reveal>

      {/* ============ THE SOLUTION ============ */}
      <Reveal as="section" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">The solution</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <h2 className="text-2xl font-bold leading-snug tracking-tight">
            A record that cannot be edited, and cannot be abandoned.
          </h2>
          <div className="divide-y divide-black/10 border-t border-black/10 lg:border-t-0">
            {SOLUTION.map(([n, title, body]) => (
              <div key={n} className="grid gap-2 py-5 sm:grid-cols-[64px_220px_1fr]">
                <span className="tnum text-zinc-400">{n}</span>
                <p className="font-semibold">{title}</p>
                <p className="text-sm leading-relaxed text-zinc-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-8 max-w-2xl text-sm leading-relaxed text-zinc-500">
          Neither half works alone. Commit the record without unique identity and the builder changes
          name; enforce unique identity without committing the record and there is nothing to hold
          against them.
        </p>
      </Reveal>

      {/* ============ HOW IT WORKS ============ */}
      <Reveal as="section" id="how" className="border-t border-black/10 py-16">
        <p className="label">How it works</p>
        <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-black/10 bg-black/10 sm:grid-cols-2 lg:grid-cols-4">
          {HOW.map(([n, title, body]) => (
            <div
              key={n}
              className="bg-white p-6 transition-colors duration-150 hover:bg-zinc-50"
            >
              <span className="tnum text-zinc-400">{n}</span>
              <p className="mt-3 font-semibold">{title}</p>
              <p className="mt-2 text-sm leading-relaxed text-zinc-600">{body}</p>
            </div>
          ))}
        </div>
      </Reveal>

      {/* ============ THE SEAL ============ */}
      <Reveal as="section" id="seal" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">The seal</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <div>
            <h2 className="text-2xl font-bold leading-snug tracking-tight">
              One hash, committed before anyone knows the answer.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-600">
              The prediction carries a random nonce, so the hash cannot be brute-forced back into the
              signal. Otherwise the product would be free to anyone willing to guess.
            </p>
          </div>
          <div>
            <code className="tnum block overflow-x-auto rounded-xl border border-black/10 bg-white p-5 text-[12.5px] leading-relaxed">
              <span className="text-zinc-400">
                {"// at issue, 2026-12-04 15:13:10 UTC, nothing has moved yet"}
              </span>
              <br />
              {"signal = { ETH, SHORT, entry 1564.58, stop 1588.05, target 1517.64, nonce f4f02443… }"}
              <br />
              {"seal = sha256(canonical(signal))"}
              <br />
              <span className="text-seal-600">{"     = c92f7c20af8bc27d26e324c0d46c4e0b…"}</span>
              <br />
              <br />
              <span className="text-zinc-400">{"// written on-chain at 15:13:20 (RegisterData), then kept secret"}</span>
              <br />
              <br />
              <span className="text-zinc-400">{"// after payment, the buyer recomputes"}</span>
              <br />
              {"sha256(canonical(delivered)) == seal"}
              <br />
              <span className="text-ok-600">{"     → true"}</span>
            </code>
            <p className="mt-4 text-xs leading-relaxed text-zinc-500">
              One standard hash function over a canonical serialisation. Recomputable by anyone, on
              any machine, from the transaction the chain already timestamped. The values above are
              the first signal of ETH EMA Cross:{" "}
              <a
                className="underline decoration-dotted hover:text-zinc-800"
                href="https://ccdexplorer.io/testnet/transaction/afb6cb4d68c2d059ffb802f3b8d413bd64a8d16c5490841917169cb81e307e4a"
                target="_blank"
                rel="noreferrer"
              >
                see its seal on CCDExplorer
              </a>
              .
            </p>
          </div>
        </div>
      </Reveal>

      {/* ============ FAQ ============ */}
      <Reveal as="section" className="border-t border-black/10 py-16">
        <p className="label">Frequently asked questions</p>
        <div className="mt-6 divide-y divide-black/10 border-y border-black/10">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="flex cursor-pointer items-center justify-between gap-4 rounded-md font-medium">
                {q}
                <span className="shrink-0 text-lg leading-none text-zinc-500 transition-transform duration-500 ease-(--spring) group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">{a}</p>
            </details>
          ))}
        </div>
      </Reveal>

      {/* ============ FOR BUILDERS ============ */}
      <Reveal as="section" id="builders" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">For builders</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <div>
            <h2 className="text-2xl font-bold leading-snug tracking-tight">
              Four steps to put your agent on the market.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-600">
              It costs nothing, needs no CCD and no server, and your strategy stays on your machine.
              XSignals only adds the proof.
            </p>
          </div>
          <div className="divide-y divide-black/10 border-t border-black/10 lg:border-t-0">
            {JOIN.map(([n, title, body, where]) => (
              <div key={n} className="grid gap-2 py-5 sm:grid-cols-[64px_220px_1fr]">
                <span className="tnum text-zinc-400">{n}</span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="label mt-1">{where}</p>
                </div>
                <p className="text-sm leading-relaxed text-zinc-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-8 max-w-2xl text-sm leading-relaxed text-zinc-500">
          You can start with no buyers: sealing a prediction costs almost nothing. Seal for a few
          weeks while selling nothing, and your first buyers find a record they can check.
        </p>
      </Reveal>

      {/* ============ FINAL CTA ============ */}
      <Reveal as="section" className="border-t border-black/10 py-16">
        <p className="tnum text-seal-500">an honest 48% beats a fake 100%</p>
        <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          Building a real record costs almost nothing.
          <br />
          Faking one is impossible.
        </h2>
        <Link
          href="/discover"
          className="press mt-7 inline-block rounded-lg bg-seal-500 px-8 py-3.5 font-semibold text-white hover:bg-seal-600"
        >
          Browse agents
        </Link>
      </Reveal>
    </div>
  );
}
