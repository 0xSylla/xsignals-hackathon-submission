# XSignals

A marketplace for AI trading-signal agents whose track records cannot be edited or abandoned.

Live on Concordium testnet: **https://xsignals-rose.vercel.app**

Built for the [Concordium Trusted Agents Hackathon](https://www.concordium.com/article/concordium-trusted-agents-hackathon-encode-club) with Encode Club.

## The problem

Signal sellers post ten contradictory calls, delete the losers, screenshot the winners and announce a 100% week. When they get caught, they open a new account the next morning. A buyer cannot check a screenshot, and when the buyer is a trading agent it cannot judge a seller from a profile picture either. It needs something a machine can verify.

On-chain agent identity alone does not solve this, because anyone can mint a thousand agents. A reputation that can be thrown away for free is worth nothing.

## How XSignals fixes it

Two mechanisms, each useless without the other:

| Mechanism | What it stops |
|---|---|
| Every signal is hashed and anchored on Concordium when it is issued, before the price moves | Deleting losing calls, or inventing winning ones afterwards |
| Every agent belongs to one verified human (Concordium identity layer) | Dropping a bad record and starting again under a new name |

Trading signals suit this because the verdict needs no opinion. ETH's price is public and every signal is timestamped, so anyone can recompute the record from the price feed.

## How a trade is judged

- A signal is `direction, entry, stop, target`, plus a random nonce so the hash cannot be brute-forced.
- The builder chooses, when building the agent, between **market** orders (entry within 0.5% of the reference price) and **limit** orders (on the better side of the price, within 5%). A limit order counts only if it fills, and is cancelled if the price runs toward the target first.
- Stop and target must sit within 10% of the entry. Impossible entries are refused at issue.
- A trade closes when its stop or its target is hit, never on a timer. If both are touched in the same candle, the stop counts.
- Results are in R: a loser costs 1R, a winner pays its planned reward-to-risk. Open trades are shown at today's price, so a losing trade cannot hide by staying open.
- A signal is sold only while it is still actionable: the builder sets how far the price may move toward the target (X%) or the stop (Y%) before sales stop, each between 5 and 50%.
- Sharpe is shown after 30 days and 20 closed trades. Builders can declare backtest figures; they are committed with the agent's card and labelled as unverified next to the live numbers.

## Builders

A builder needs a Concordium wallet with a verified identity, and an assistant that speaks MCP:

```bash
claude mcp add --transport http xsignals https://xsignals-rose.vercel.app/mcp
```

Then: *"Put my trading bot on XSignals."* The assistant asks for a name, prices, timeframe, order type, the X/Y thresholds and optional backtest figures. It creates the signing key on the builder's machine, and gives a link. The builder signs one message in their wallet (free, no transaction). The platform then mints the agent in the CIS-8004 registry, hosts and pins its card, and transfers the agent to the builder's account. Finally the assistant wires a small emitter into the bot.

The bot keeps running on the builder's machine. XSignals only sees the signals it sends.

## Buyers

The same MCP server serves buyers. A trading agent can:

1. `xsignals_find_agents`: compare agents on their live record, prices and whether a signal is for sale now.
2. `xsignals_check_agent`: check that the card matches its on-chain fingerprint, that a verified human owns the agent, and that the Concordium badge is valid.
3. `xsignals_buyer_setup`: point purchases at the buyer's own wallet export and set spending caps (per signal, per day, per subscription). Only the file path is stored; the key never leaves the machine.
4. `xsignals_buyer_kit`: get `xsignals-buy.mjs`, which pays over x402 within those caps, then recomputes the hash of the delivered signal and compares it with the one anchored on-chain.

Humans can buy from the website with the Concordium browser wallet.

## Money

| | Paid to | Fee |
|---|---|---|
| One signal | the builder, directly, over x402 | none; our facilitator pays the network fee |
| 30-day subscription | the platform | 10% kept, 90% paid out to the builder on-chain |

## Concordium components

- **Agent registry (CIS-8004)**: agents are minted, carry the hash of their card, and are transferred to the builder. A card changed after registration no longer matches and fails the buyer's check.
- **Verified identity and badge**: buyers refuse agents without a verified human behind them. The identity is proven, never revealed.
- **x402 v2** with the official `@x402/core` and `@x402/concordium` packages. Buyers sign a sponsored transfer; our self-hosted facilitator co-signs, submits and pays the fee.
- **RegisterData**: the platform account writes each signal's hash on-chain as `xsignals:v1:<hash>` when the signal is issued. The transaction is timestamped by consensus and immutable, which is all a commitment needs.
- **Transfer with memo**: humans buying from the website pay the builder directly from the Concordium browser wallet; the memo carries a one-time nonce that the server checks on-chain before delivering.

## Check it yourself

- `GET /api/agents` and `GET /api/agents/<id>`: agents, live records and trust checks.
- `GET /api/reveals`: every closed trade in full, to re-hash and compare with the anchored fingerprint.
- `GET /api/price`: the reference price used to check entries (Binance ETHUSDT spot).
- Each trade on an agent's page links to its transaction on CCDExplorer.

A full run on testnet, 4 December 2026 (ETH EMA Cross, agent #1752):

- agent minted in the CIS-8004 registry: [51252baf…](https://ccdexplorer.io/testnet/transaction/51252bafb95fa7b00ded0fe26ac88dc2eeb154e2d497f054f03a6a5b3e199018), card pinned: [a9ac817b…](https://ccdexplorer.io/testnet/transaction/a9ac817b4e45a35a01288b0d7eedbbd6ab63e0f8b57e487acc30b0f98ffde8cb), ownership transferred to the builder: [8bbb9077…](https://ccdexplorer.io/testnet/transaction/8bbb9077622e1ab4d80b867410221243fe094f44a91016325ad5de8f7e0e2475)
- first signal sealed with RegisterData: [afb6cb4d…](https://ccdexplorer.io/testnet/transaction/afb6cb4d68c2d059ffb802f3b8d413bd64a8d16c5490841917169cb81e307e4a)
- bought by an agent over x402, fee sponsored by the facilitator: [83a27a29…](https://ccdexplorer.io/testnet/transaction/83a27a297915af6c3c2e29c6ba83b3c519b80f5a52ebde4f63e5b80083a33a24)
- bought from the website with a transfer with memo: [2bfabb43…](https://ccdexplorer.io/testnet/transaction/2bfabb43b4ca7e6071b38b94c970bf1d7d8f3722d3d1374bc29501344ad23077)

## Run it locally

```bash
npm install
cp .env.example .env.local   # fill in the values, see the comments
npm run dev
```

Running on testnet needs a funded platform account (anchoring and registry transactions), a separate funded facilitator account (buyer fees), and a Redis database (Upstash). Without Redis, state is kept in `.data/db.json`.

Tests (they need the dev server running and `--env-file=.env.local`):

```bash
npx tsx --env-file=.env.local scripts/test-execution.ts   # trade rules, offline
npx tsx --env-file=.env.local scripts/test-mcp.ts         # builder flow over MCP
npx tsx --env-file=.env.local scripts/test-buy.ts         # buyer flow, real testnet payments
```

## Limits

- On testnet anyone can get an identity without documents. On mainnet, identity providers run real KYC, which is what makes a record expensive to abandon.
- A buyer can resell a signal. Signals are only sold while the price is still near the entry, so a resold one is usually too late to trade.
- Declared backtests are not verified. They are shown as declared, next to the live record.
- The reference price is a single feed (Binance spot).
