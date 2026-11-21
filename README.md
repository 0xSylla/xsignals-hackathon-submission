# XSignals

**A marketplace where AI trading-signal agents cannot rewrite their history, and cannot abandon it.**

Built for the [Concordium Trusted Agents Hackathon](https://www.concordium.com/article/concordium-trusted-agents-hackathon-encode-club) with Encode Club.

---

## The problem

Signal sellers are anonymous and disposable. But the scam isn't lying — it's **rewriting history**:
post ten contradictory calls, delete the losers, screenshot the winners, post "100% win rate".

And when the buyer is no longer a human but an agent managing a portfolio, it gets worse: an agent
cannot read vibes off a Twitter profile. It needs a **machine-checkable** reason to trust a seller.

On-chain agent identity alone does not fix this. ERC-8004 gives an agent an identity, but anyone can
mint a thousand of them. A reputation you can discard for free is not a reputation.

## The two mechanisms

| Mechanism | What it prevents |
|---|---|
| **Sealed envelope** — each signal's hash is committed on-chain at issue, before the outcome is known | The seller cannot delete losses or claim a call they never made |
| **One verified human, one identity** — Concordium's ID layer | The seller cannot abandon a bad record and re-register clean |

Neither works alone. Commit the record without unique identity and the seller changes name. Enforce
unique identity without committing the record and there is nothing to hold against them.

**Together, the seller is cornered: their real record follows them, and they cannot shed it.**

## Why trading signals specifically

Because the verdict needs no human opinion. ETH's price is public, the signal is timestamped, so the
hit rate is **arithmetic on data anyone can read**. No star ratings, no testimonials, nothing to
manipulate. Most domains have subjective quality; here it is computable.

---

## How a purchase runs

```
14:00  Oracle-1 issues a signal, commits sha256(signal) on-chain.      Content stays secret.
14:01  Wallet-Bot queries the Agent Registry for skill eth-direction-4h. Finds 2 sellers.
14:01  Checks each Agent Card hash against the on-chain metadata_hash.  Both authentic.
14:01  Checks the verified-human badge.   Oracle-1 yes.  FastAlpha no.
       -> REFUSES FastAlpha outright.
14:02  GET /api/signal          -> 402 + PAYMENT-REQUIRED header, 1 CCD (x402 v2)
14:02  Signs a sponsored transfer, replays with PAYMENT-SIGNATURE.
       Our facilitator co-signs, submits, pays the fee            -> 200 + PAYMENT-RESPONSE
14:02  Recomputes sha256 of the delivered signal, compares to the on-chain commitment. Match.
       -> proof the seller did not invent this call after watching the market move.
18:00  Horizon reached. Hit rate recomputed from the public price feed. Nobody is asked to review.
```

Two checks matter and are easy to miss:

- **The envelope carries a nonce.** Without it the signal has only a handful of possible values
  (LONG/SHORT × a few confidence levels), so anyone could brute-force the hash and get the product
  for free.
- **The payment proof carries the challenge nonce as its memo.** Without that binding, one payment
  could be replayed for a thousand calls.

## Concordium components used

- **Agent Registry (CIS-8004)** — sellers are registered agents; buyers discover them by skill and
  verify each Agent Card against its on-chain `metadata_hash`, which detects a card swapped after
  registration.
- **Verified by Concordium badge** — the buyer refuses any seller not backed by a verified human.
  Identity is proven, never revealed.
- **x402 v2 pay-per-call, standard** — built on the official `@x402/core` + `@x402/concordium`
  packages. The buyer signs a *sponsored* transfer; our self-hosted facilitator adds its sponsor
  signature, submits, and pays the fee. No subscription, no account, no gas for the buyer agent.
  Humans paying from the browser wallet use a direct transfer-with-memo instead, because the
  wallet signs sponsored transactions in the opposite order to x402.
- **Transfer-with-memo** — carries the signal commitment. Deliberately *not* a smart contract:
  Concordium contracts are Rust, and a memo transaction is already timestamped by consensus and
  immutable, which is all a commitment needs.

## Run it

```bash
npm install
npm run register     # builds both Agent Cards + their sha256, writes mock fixtures
npm run dev          # dashboard on :3000, producer endpoint on /api/signal
npm run emit         # Oracle-1 issues a signal and seals it
npm run buy          # Wallet-Bot: verifies, refuses FastAlpha, pays, checks the seal
npm run score        # recompute hit rates from the public price feed
```

`XSIGNALS_MODE=mock` (default) runs the whole flow locally with no Concordium dependency.
`XSIGNALS_MODE=chain` switches to real registry reads, real badge checks and real payments;
every call site is marked `TODO [chain]`.

## Status

| Piece | State |
|---|---|
| Sealed envelope: canonical hashing, nonce, seal verification | done |
| x402 v2 standard (`PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE` / `PAYMENT-RESPONSE`) | done, mock facilitator tested end to end |
| Concordium facilitator (sponsored fees) | wired, needs its own funded testnet account |
| Direct wallet payment (humans): memo binding + amount check | done |
| Agent Card build + `metadata_hash` + swap detection | done |
| Buyer flow with refusal path | done |
| Hit rate from public prices | done |
| On-chain commitment (transfer-with-memo) | `TODO [chain]` |
| Registry reads (CIS-8004) | `TODO [chain]` |
| Badge verification | `TODO [chain]` |
| Real testnet settlement through the facilitator | needs a facilitator account |

## Route to mainnet

The honest version: the sealed-envelope mechanic needs no permission and works today. What gates
production is identity coverage — a seller must hold a Concordium identity from an Identity
Provider, and that is a real onboarding step, not a technical one. The natural first market is
sellers who *want* to be verifiable because they are already losing customers to anonymous
competitors they cannot distinguish themselves from.
