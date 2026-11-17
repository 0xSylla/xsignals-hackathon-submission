import { load } from "./store";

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
  live: boolean;
  lastIssuedAt: string | null;
  /** Expiration du signal en cours, s'il y en a un. */
  liveUntil: string | null;
  /** Cadence observee, pour que le vide soit une information et pas une panne. */
  perDay: number | null;
  total: number;
};

export function agentStatus(agentId: string, now = Date.now()): AgentStatus {
  const db = load();
  const mine = db.commitments
    .filter((c) => c.agentId === agentId)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  if (!mine.length) {
    return { live: false, lastIssuedAt: null, liveUntil: null, perDay: null, total: 0 };
  }

  const expiryOf = (c: (typeof mine)[number]) =>
    new Date(c.issuedAt).getTime() + c.horizonHours * 3_600_000;

  const live = mine.find((c) => expiryOf(c) > now);

  // Cadence sur la periode reellement couverte, pas sur une fenetre arbitraire.
  const oldest = new Date(mine[mine.length - 1].issuedAt).getTime();
  const spanDays = Math.max((now - oldest) / 86_400_000, 1 / 24);
  const perDay = mine.length > 1 ? mine.length / spanDays : null;

  return {
    live: Boolean(live),
    lastIssuedAt: mine[0].issuedAt,
    liveUntil: live ? new Date(expiryOf(live)).toISOString() : null,
    perDay: perDay ? Math.round(perDay * 10) / 10 : null,
    total: mine.length,
  };
}
