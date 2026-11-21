import type { Commitment } from "./store";
import type { OpenTrade } from "./trades";

/**
 * L'etat d'un agent a l'instant present.
 *
 * Une strategie ne se declenche pas sur commande : elle attend que le marche
 * fasse quelque chose. Il peut n'y avoir rien pendant six heures, puis trois
 * signaux en vingt minutes. L'acheteur doit donc pouvoir savoir, gratuitement,
 * s'il y a quelque chose a acheter -- et sinon, a quelle frequence cet agent
 * emet, pour decider s'il vaut la peine d'etre surveille.
 */
export type AgentStatus = {
  /** Un signal est en vente maintenant : trade ouvert dont le prix n'a pas encore fait trop de chemin. */
  live: boolean;
  /** Trades encore en cours (vendables ou non). */
  open: number;
  lastIssuedAt: string | null;
  /** Cadence observee, pour que le vide soit une information et pas une panne. */
  perDay: number | null;
  total: number;
};

/**
 * Calcule depuis des donnees deja chargees : une page en affiche plusieurs.
 * @param open les trades ouverts, tels que refreshTrades les a constates.
 */
export function agentStatus(agentId: string, all: Commitment[], open: OpenTrade[], now = Date.now()): AgentStatus {
  const mine = all
    .filter((c) => c.agentId === agentId)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  const running = open.filter((t) => t.commitment.agentId === agentId);
  const live = running.some((t) => t.state.phase === "pending" || t.state.sellable);

  if (!mine.length) return { live: false, open: 0, lastIssuedAt: null, perDay: null, total: 0 };

  // Cadence sur la periode reellement couverte, pas sur une fenetre arbitraire.
  const oldest = new Date(mine[mine.length - 1].issuedAt).getTime();
  const spanDays = Math.max((now - oldest) / 86_400_000, 1 / 24);
  const perDay = mine.length > 1 ? mine.length / spanDays : null;

  return {
    live,
    open: running.length,
    lastIssuedAt: mine[0].issuedAt,
    perDay: perDay ? Math.round(perDay * 10) / 10 : null,
    total: mine.length,
  };
}
