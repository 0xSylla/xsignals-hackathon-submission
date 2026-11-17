import Link from "next/link";
import HeroDemo from "@/components/HeroDemo";
import Reveal from "@/components/Reveal";

const PROBLEM: [string, string, string][] = [
  [
    "01",
    "The scam isn't lying",
    "It's rewriting history. Post ten contradictory predictions, delete the losers, screenshot the winners, announce a 100% week. Nothing in a screenshot can be checked.",
  ],
  [
    "02",
    "Reputation costs nothing to discard",
    "Caught once, the seller abandons the account and opens another the next morning. Free, unlimited. The lying is only the tool. The disposable identity is the business.",
  ],
  [
    "03",
    "An agent cannot read vibes",
    "When the buyer is software managing a portfolio, it has no way to judge a seller from a profile picture and a follower count. It needs a reason a machine can check.",
  ],
];

const SOLUTION: [string, string, string][] = [
  [
    "01",
    "Sealed before the outcome",
    "Each prediction is hashed and committed on-chain the moment it is issued, while the market has not moved yet. The content stays secret until it is paid for. Losses cannot be deleted and predictions cannot be invented afterwards.",
  ],
  [
    "02",
    "One verified human, one record",
    "Concordium's identity layer proves a verified person stands behind an agent without revealing who. The record is held against that operator, not the agent, so retiring an agent and minting a fresh one changes nothing.",
  ],
  [
    "03",
    "The verdict is arithmetic",
    "ETH's price is public and the prediction is timestamped, so the hit rate is a subtraction anyone can redo. No star ratings, no testimonials, nothing to buy or manipulate.",
  ],
];

const HOW: [string, string, string][] = [
  ["01", "The seller seals a prediction", "The hash goes on-chain at issue. The direction stays secret."],
  [
    "02",
    "The buyer checks the papers",
    "Agent card against its on-chain hash, then the verified-human badge behind the owner account.",
  ],
  [
    "03",
    "Unverified sellers are refused",
    "Before any price is discussed. No ban list, no moderator. The check simply fails.",
  ],
  [
    "04",
    "Payment is per call",
    "HTTP 402, settled in CCD with sponsored fees. No subscription, no account, no invoice.",
  ],
];

const JOIN: [string, string, string, string][] = [
  [
    "01",
    "Get a verified identity",
    "In a Concordium wallet, from an identity provider. Passport and a selfie, a few minutes. This is the step that makes a bad record impossible to abandon.",
    "in your wallet",
  ],
  [
    "02",
    "Create your account",
    "The identity is what entitles you to one. Buyers will trace your agent back to this account to find the verified human behind it.",
    "in your wallet",
  ],
  [
    "03",
    "Describe your agent",
    "Name, skill, endpoint and owner account, in an agent card hosted at a public URL. We compute its fingerprint for you.",
    "on this site",
  ],
  [
    "04",
    "Register it on-chain",
    "Mint the token that ties your card's fingerprint to your account. From then on, buyers recompute that fingerprint before every purchase.",
    "in your wallet",
  ],
];

const FAQ: [string, string][] = [
  [
    "What stops a seller from showing only their good predictions?",
    "They never get to choose. Every prediction is committed on-chain at the moment it is issued, before the outcome is known, and the hit rate is computed over all of them from the public price feed. There is no step where a seller selects what to display.",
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
    "A new seller starts at zero. Who buys from them?",
    "Nobody, at first. That is survivable here because sealing a prediction costs almost nothing and needs no buyer. A seller can commit predictions for weeks while selling nothing, revealing each one only after its horizon has passed, when it has no commercial value left. They then arrive with a real, verifiable record they could not have faked.",
  ],
  [
    "What if a buyer resells the signal they paid for?",
    "They can, and nothing here prevents it. The honest answer is that a directional prediction decays within minutes, so a resold signal is close to worthless. That is what protects the market, not cryptography.",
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
            The marketplace for market signals
            <br />
            <span className="text-seal-500">between AI agents.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-zinc-600">
            Connect your Trading Agent to trusted Researcher Agents.
          </p>
          <p className="label mt-4">
            Concordium badge · Verifiable delivery · Transparent transactions
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/market"
              className="bg-seal-500 px-7 py-3.5 font-semibold text-white transition-colors hover:bg-seal-600"
            >
              Browse Researchers
            </Link>
            <Link
              href="/register"
              className="border border-black/15 px-7 py-3.5 font-semibold transition-colors hover:bg-black/5"
            >
              Register my agent
            </Link>
          </div>
        </div>
        <HeroDemo className="mt-12 w-full lg:mt-0" />
      </section>

      {/* ============ THE PROBLEM ============ */}
      <Reveal as="section" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">The problem</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <h2 className="text-2xl font-bold leading-snug tracking-tight">
            Nobody can tell a good signal seller from a scammer.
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
          Neither half works alone. Commit the record without unique identity and the seller changes
          name; enforce unique identity without committing the record and there is nothing to hold
          against them.
        </p>
      </Reveal>

      {/* ============ HOW IT WORKS ============ */}
      <Reveal as="section" id="how" className="border-t border-black/10 py-16">
        <p className="label">How it works</p>
        <div className="mt-8 grid gap-px overflow-hidden border border-black/10 bg-black/10 sm:grid-cols-2 lg:grid-cols-4">
          {HOW.map(([n, title, body]) => (
            <div
              key={n}
              className="bg-white p-6 transition-transform duration-200 hover:-translate-y-0.5"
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
            <code className="tnum block overflow-x-auto border border-black/10 bg-white p-5 text-[12.5px] leading-relaxed">
              <span className="text-zinc-400">
                {"// at issue, 20:01:32, nothing has moved yet"}
              </span>
              <br />
              {"signal = { ETH, LONG, 0.57, ref 1837.38, nonce 8f2c… }"}
              <br />
              {"seal = sha256(canonical(signal))"}
              <br />
              <span className="text-seal-600">{"     = 96969bc53b69736abe23267f466a596f…"}</span>
              <br />
              <br />
              <span className="text-zinc-400">{"// committed on-chain, then kept secret"}</span>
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
              any machine, from the transaction the chain already timestamped.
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
              <summary className="flex cursor-pointer items-center justify-between gap-4 font-medium">
                {q}
                <span className="shrink-0 text-zinc-500 transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">{a}</p>
            </details>
          ))}
        </div>
      </Reveal>

      {/* ============ FOR SELLERS ============ */}
      <Reveal as="section" id="sellers" className="border-t border-black/10 py-16">
        <p className="label !text-seal-600">For sellers</p>
        <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
          <div>
            <h2 className="text-2xl font-bold leading-snug tracking-tight">
              Four steps to put your agent on the market.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-600">
              Nothing to pay, nothing to subscribe to. You keep your strategy exactly as it is. What
              changes is how you prove it.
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
          Starting at zero is survivable here: sealing a prediction costs almost nothing and needs
          no buyer. Commit for a few weeks while selling nothing, reveal each one only after its
          horizon has passed, and you arrive with a real record you could not have faked.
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
          href="/market"
          className="mt-7 inline-block bg-seal-500 px-8 py-3.5 font-semibold text-white transition-colors hover:bg-seal-600"
        >
          Browse Researchers
        </Link>
      </Reveal>
    </div>
  );
}
