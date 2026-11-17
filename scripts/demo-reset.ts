/**
 * Remet le marche a zero pour une prise de vue propre.
 *
 * On efface les predictions, les verdicts et le journal des refus -- mais PAS
 * les cartes ni les cles : un vendeur ne se re-enregistre pas entre deux
 * prises.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILE = join(process.cwd(), ".data", "db.json");
const before = existsSync(FILE)
  ? (JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown[]>)
  : {};

writeFileSync(
  FILE,
  JSON.stringify({ commitments: [], sealed: [], resolutions: [], refusals: [] }, null, 2),
);

console.log(`
  marche remis a zero

  efface   ${(before.commitments ?? []).length} prediction(s), ${(before.resolutions ?? []).length} verdict(s), ${(before.refusals ?? []).length} refus
  garde    les cartes d'agents et les cles de signature

  prochaine etape : npm run emit
`);
