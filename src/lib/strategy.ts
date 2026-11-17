import { priceAt, priceNow } from "./price";

/**
 * Placeholder : a remplacer par la logique de ton bot ETH 2-candle.
 * Le reste du projet ne depend pas de la qualite de la strategie --
 * il depend du fait qu'elle soit HORODATEE et IMPOSSIBLE A REECRIRE.
 *
 * Elle doit en revanche produire un vrai trade : une entree, un stop et un
 * objectif. Sans stop, "R" n'a aucune definition et deux vendeurs ne sont
 * pas comparables.
 */
export type Decision = {
  direction: "LONG" | "SHORT";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  confidence: number;
  horizonHours: number;
};

/** Risque fixe a 0,8 % du prix, objectif a 2R. Volontairement simple et lisible. */
const STOP_PCT = 0.008;
const TARGET_RR = 2;

/**
 * L'horizon, en heures, fractions acceptees.
 *
 * Reglable par l'environnement pour la demo : avec 0.03 (environ 2 minutes),
 * on filme le cycle entier -- scellement, vente, expiration, revelation,
 * verdict -- au lieu d'attendre quatre heures devant la camera.
 */
const HORIZON_HOURS = Number(process.env.SIGNAL_HORIZON_HOURS ?? 4);

export async function decide(): Promise<Decision> {
  const now = await priceNow();
  const twoHoursAgo = await priceAt(new Date(Date.now() - 2 * 3_600_000));
  const change = (now - twoHoursAgo) / twoHoursAgo;
  const direction: "LONG" | "SHORT" = change >= 0 ? "LONG" : "SHORT";

  const risk = now * STOP_PCT;
  const stopLoss = direction === "LONG" ? now - risk : now + risk;
  const takeProfit =
    direction === "LONG" ? now + risk * TARGET_RR : now - risk * TARGET_RR;

  return {
    direction,
    entry: round2(now),
    stopLoss: round2(stopLoss),
    takeProfit: round2(takeProfit),
    confidence: Math.min(0.5 + Math.abs(change) * 20, 0.95),
    horizonHours: HORIZON_HOURS,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
