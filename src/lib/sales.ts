import { createHash, randomBytes } from "node:crypto";
import { CONCORDIUM_ADDRESS_REGEX } from "@x402/concordium";
import { checkBadge, type BadgeResult } from "./badge";
import { PAYMENT_MODE } from "./mode";
import { fetchAgentCard, findAgents, type AgentCard, type RegistryEntry } from "./registry";
import {
  getPayout,
  payouts,
  putPayout,
  withLock,
  putSubscription,
  subscriptions,
  type Commitment,
  type Payout,
  type Subscription,
} from "./store";
import { DEFAULT_MONTHLY_CCD, DEFAULT_PRICE_CCD, readWalletExport, type Terms } from "./x402";

/**
 * Les deux facons d'acheter, et l'argent qui va avec.
 *
 *   AU SIGNAL     paye DIRECTEMENT au vendeur. Aucune commission. x402 standard :
 *                 n'importe quel agent x402 peut acheter.
 *   ABONNEMENT    30 jours de signaux, paye a la PLATEFORME, qui garde sa
 *                 commission et reverse aussitot le reste au vendeur, on-chain.
 *
 * Pour l'abonnement, la plateforme detient l'argent du vendeur quelques
 * secondes. D'ou une regle : la dette est ECRITE avant le virement. Si le
 * serveur tombe entre les deux, elle reste visible et sera reglee au prochain
 * passage. Un reversement ne se perd jamais.
 */

export const SUBSCRIPTION_DAYS = 30;
/** Commission de la plateforme sur les abonnements, en points de base (1000 = 10 %). */
export const PLATFORM_FEE_BPS = BigInt(process.env.PLATFORM_FEE_BPS ?? "1000");

export type Agent = { entry: RegistryEntry; card: AgentCard };

export async function getAgent(agentId: string): Promise<Agent | null> {
  const entry = (await findAgents("")).find((e) => e.tokenId === agentId);
  if (!entry) return null;
  const { card } = await fetchAgentCard(entry.agentUri);
  return { entry, card };
}

/**
 * Le proprietaire ACTUEL de l'agent a-t-il toujours une identite verifiee ?
 *
 * Verifie a l'inscription ne suffit pas : une identite expire, et un NFT
 * d'agent se transfere -- a n'importe qui, y compris un compte sans identite.
 * On le reverifie donc chaque fois qu'on accepte de l'argent ou un engagement,
 * sur le proprietaire que donne la chaine.
 *
 * Cache court : une identite expire au mois pres, pas a la seconde. Un
 * resultat "inconnu" (chaine illisible) n'est jamais garde.
 */
const standingCache = new Map<string, { at: number; result: BadgeResult }>();
const VERIFIED_TTL_MS = 10 * 60_000;
const REFUSED_TTL_MS = 60_000;

export type Standing =
  | { ok: true }
  | { ok: false; status: 403 | 503; error: string; reason: string };

/** L'identite d'un compte, avec le meme cache. Aussi utilise par le marche. */
export async function identityOf(owner: string): Promise<BadgeResult> {
  const hit = standingCache.get(owner);
  const ttl = hit?.result.status === "verified" ? VERIFIED_TTL_MS : REFUSED_TTL_MS;
  let result = hit && Date.now() - hit.at < ttl ? hit.result : null;
  if (!result) {
    result = await checkBadge(owner);
    if (result.status !== "unknown") standingCache.set(owner, { at: Date.now(), result });
  }
  return result;
}

export async function ownerStanding(agent: Agent): Promise<Standing> {
  const result = await identityOf(agent.entry.ownerAccount);
  if (result.status === "verified") return { ok: true };
  if (result.status === "unknown") {
    return { ok: false, status: 503, error: "the owner's identity cannot be read right now, try again", reason: result.reason };
  }
  return {
    ok: false,
    status: 403,
    error: "the owner of this agent no longer has a verified identity: it cannot sell or commit",
    reason: result.reason,
  };
}

/**
 * Un destinataire doit etre une vraie adresse Concordium. Une chaine vide
 * passerait sinon pour un paiement valide vers personne.
 */
function assertAccount(address: string, what: string): string {
  if (!CONCORDIUM_ADDRESS_REGEX.test(address)) {
    throw new Error(`${what} : "${address}" n'est pas une adresse Concordium valide`);
  }
  return address;
}

/** Au signal : le vendeur est paye directement, au prix declare dans sa carte. */
export function perSignalTerms(agent: Agent): Terms {
  return {
    payTo: assertAccount(agent.entry.ownerAccount, `proprietaire de l'agent ${agent.entry.tokenId}`),
    priceCcd: agent.card.xsignals?.pricing?.perSignalCcd ?? DEFAULT_PRICE_CCD,
  };
}

/** Le compte de la plateforme : il encaisse les abonnements et reverse aux vendeurs. */
export function platformAddress(): string {
  const inline = process.env.CCD_PLATFORM_KEY_JSON ?? "";
  if (inline) {
    const json = inline.trim().startsWith("{") ? inline : Buffer.from(inline, "base64").toString("utf8");
    return (JSON.parse(json) as { value: { address: string } }).value.address;
  }
  const file = process.env.CCD_PLATFORM_KEY_FILE ?? "";
  if (file) return readWalletExport(file).address;
  const fallback = process.env.PLATFORM_ACCOUNT ?? process.env.PAYMENT_RECIPIENT ?? "";
  if (!fallback) throw new Error("aucun compte plateforme : CCD_PLATFORM_KEY_FILE ou PLATFORM_ACCOUNT");
  return fallback;
}

/** Abonnement : la plateforme encaisse, au prix mensuel declare dans la carte. */
export function subscriptionTerms(agent: Agent): Terms {
  return {
    payTo: assertAccount(platformAddress(), "compte plateforme"),
    priceCcd: agent.card.xsignals?.pricing?.perMonthCcd ?? DEFAULT_MONTHLY_CCD,
  };
}

/** Le partage, en microCCD, sans flottant. Le vendeur recoit tout ce qui n'est pas la commission. */
export function split(paidMicro: string): { fee: string; sellerShare: string } {
  const paid = BigInt(paidMicro);
  const fee = (paid * PLATFORM_FEE_BPS) / 10_000n;
  return { fee: fee.toString(), sellerShare: (paid - fee).toString() };
}

// ---------------------------------------------------------------------------
// Abonnements
// ---------------------------------------------------------------------------

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Cree l'abonnement et la dette envers le vendeur, puis tente le reversement.
 *
 * Un abonne deja actif est prolonge a partir de SA date d'echeance, pas
 * d'aujourd'hui : renouveler en avance ne doit rien lui faire perdre.
 */
export async function subscribe(args: {
  agent: Agent;
  subscriber: string;
  paidMicro: string;
  paymentTx: string;
}): Promise<{ subscription: Subscription; token: string; payout: Payout }> {
  const { agent, subscriber, paidMicro, paymentTx } = args;
  const agentId = agent.entry.tokenId;
  const now = Date.now();

  const current = (await subscriptions())
    .filter((s) => s.agentId === agentId && s.subscriber === subscriber)
    .reduce((latest, s) => Math.max(latest, new Date(s.expiresAt).getTime()), now);

  const token = randomBytes(32).toString("hex");
  const { fee, sellerShare } = split(paidMicro);
  const subscription: Subscription = {
    id: randomBytes(8).toString("hex"),
    agentId,
    subscriber,
    startsAt: new Date(now).toISOString(),
    expiresAt: new Date(current + SUBSCRIPTION_DAYS * 86_400_000).toISOString(),
    paid: paidMicro,
    fee,
    sellerShare,
    paymentTx,
    tokenHash: hashToken(token),
  };

  // La dette d'abord, le virement ensuite.
  const payout: Payout = {
    id: randomBytes(8).toString("hex"),
    subscriptionId: subscription.id,
    agentId,
    to: agent.entry.ownerAccount,
    amount: sellerShare,
    status: "due",
    txHash: null,
    attemptAt: null,
    createdAt: new Date(now).toISOString(),
    sentAt: null,
    lastError: null,
  };
  await putSubscription(subscription);
  await putPayout(payout);

  return { subscription, token, payout: await sendPayout(payout) };
}

/** L'abonnement actif que ce jeton ouvre pour cet agent, s'il y en a un. */
export async function activeSubscription(agentId: string, token: string): Promise<Subscription | null> {
  const h = hashToken(token);
  const now = Date.now();
  return (
    (await subscriptions()).find(
      (s) => s.tokenHash === h && s.agentId === agentId && new Date(s.expiresAt).getTime() > now,
    ) ?? null
  );
}

// ---------------------------------------------------------------------------
// Reversements
// ---------------------------------------------------------------------------

/**
 * Envoie un reversement du, SANS JAMAIS PAYER DEUX FOIS.
 *
 *   1. un verrou : un seul traitement par dette, meme entre deux serveurs
 *   2. une tentative a deja un hash ? on demande a la chaine, on ne renvoie pas
 *        reussie            -> marquee payee
 *        en cours           -> on attend
 *        absente et expiree -> elle ne pourra plus jamais passer : on renvoie
 *   3. sinon : signer, calculer le hash, L'ECRIRE, puis envoyer
 *
 * Un echec laisse la dette "due" avec sa raison. Le cron la reprendra.
 */
export async function sendPayout(p: Payout): Promise<Payout> {
  const result = await withLock(`payout:${p.id}`, 10 * 60_000, async () => {
    const current = (await getPayout(p.id)) ?? p;
    if (current.status === "sent") return current;

    if (PAYMENT_MODE === "mock") {
      // Rien ne bouge en mock. On le marque comme tel, sans faux hash credible.
      const sent: Payout = { ...current, status: "sent", txHash: `mock:payout:${p.id}`, sentAt: new Date().toISOString() };
      await putPayout(sent);
      return sent;
    }

    const { prepareTransfer, txState, TRANSFER_EXPIRY_MINUTES } = await import("./chain");
    try {
      if (current.txHash) {
        const state = await txState(current.txHash);
        if (state === "success") {
          const sent: Payout = { ...current, status: "sent", sentAt: new Date().toISOString(), lastError: null };
          await putPayout(sent);
          return sent;
        }
        const expired =
          !current.attemptAt ||
          Date.now() - new Date(current.attemptAt).getTime() > (TRANSFER_EXPIRY_MINUTES + 2) * 60_000;
        if (state === "pending" || (state === "absent" && !expired)) return current;
        // "failed", ou "absent" apres expiration : aucun argent n'a bouge, on peut renvoyer.
      }

      const prepared = await prepareTransfer(current.to, current.amount, `xsignals:payout:${current.subscriptionId}`);
      const attempting: Payout = { ...current, txHash: prepared.hash, attemptAt: new Date().toISOString() };
      await putPayout(attempting); // le hash est ecrit AVANT l'envoi
      await prepared.send();

      const sent: Payout = { ...attempting, status: "sent", sentAt: new Date().toISOString(), lastError: null };
      await putPayout(sent);
      return sent;
    } catch (err) {
      const latest = (await getPayout(p.id)) ?? current;
      const failed: Payout = { ...latest, lastError: err instanceof Error ? err.message : String(err) };
      await putPayout(failed);
      return failed;
    }
  });
  // Verrou tenu par un autre traitement : on renvoie l'etat connu, sans rien faire.
  return result ?? (await getPayout(p.id)) ?? p;
}

/** Regle toutes les dettes en souffrance. Appele par le cron. */
export async function settleDuePayouts(): Promise<Payout[]> {
  const due = (await payouts()).filter((p) => p.status === "due");
  const out: Payout[] = [];
  for (const p of due) out.push(await sendPayout(p));
  return out;
}
