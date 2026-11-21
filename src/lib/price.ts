/**
 * Source de prix publique, sans cle d'API.
 * Elle sert deux fois : a l'emission (prix de reference) et a l'echeance
 * (verdict). C'est ce qui rend le score calculable par n'importe qui,
 * sans avis d'utilisateur ni note 5 etoiles.
 */
// Le miroir public officiel des donnees de marche Binance : memes prix, mais
// pas de blocage geographique (api.binance.com refuse les IP americaines, ou
// tournent une partie des fonctions Vercel).
const BASE = "https://data-api.binance.vision/api/v3";

export async function priceNow(symbol = "ETHUSDT"): Promise<number> {
  const res = await fetch(`${BASE}/ticker/price?symbol=${symbol}`);
  if (!res.ok) throw new Error(`prix indisponible: HTTP ${res.status}`);
  const body = (await res.json()) as { price: string };
  return Number(body.price);
}

/** Prix de cloture de la bougie 1h qui contient `at`. */
export async function priceAt(at: Date, symbol = "ETHUSDT"): Promise<number> {
  const startTime = Math.floor(at.getTime() / 3_600_000) * 3_600_000;
  const url = `${BASE}/klines?symbol=${symbol}&interval=1h&startTime=${startTime}&limit=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`historique indisponible: HTTP ${res.status}`);
  const rows = (await res.json()) as unknown[][];
  if (!rows.length) throw new Error(`aucune bougie pour ${at.toISOString()}`);
  return Number(rows[0][4]); // close
}

/** Une bougie : on ne garde que ce qui sert a trancher. */
export type Candle = { openTime: number; high: number; low: number; close: number };

/**
 * Les bougies 1 minute entre deux instants.
 *
 * Pourquoi la minute et pas l'heure : si le stop et l'objectif tombent dans la
 * meme bougie, l'OHLC ne dit pas lequel a ete touche en premier. Plus la
 * bougie est fine, plus ce cas est rare.
 */
export async function candles(
  from: Date,
  to: Date,
  symbol = "ETHUSDT",
  interval = "1m",
): Promise<Candle[]> {
  const out: Candle[] = [];
  let cursor = from.getTime();
  const end = to.getTime();

  // Binance plafonne a 1000 bougies par appel : on pagine.
  while (cursor < end) {
    const url = `${BASE}/klines?symbol=${symbol}&interval=${interval}&startTime=${cursor}&endTime=${end}&limit=1000`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`bougies indisponibles: HTTP ${res.status}`);
    const rows = (await res.json()) as unknown[][];
    if (!rows.length) break;
    for (const r of rows) {
      out.push({
        openTime: Number(r[0]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
      });
    }
    const last = Number(rows[rows.length - 1][0]);
    if (last <= cursor) break;
    cursor = last + 1;
  }
  return out;
}
