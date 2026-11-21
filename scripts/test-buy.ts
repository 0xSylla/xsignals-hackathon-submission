/**
 * Le cote ACHETEUR de bout en bout, sur le VRAI testnet, paiements reels :
 * un builder met un agent en vente, un acheteur le trouve par le MCP, installe
 * le kit, et achete -- dans ses plafonds, sceau verifie.
 *
 *   serveur : XSIGNALS_PAYMENTS=chain, CCD_PLATFORM_KEY_FILE, CCD_FACILITATOR_KEY_FILE
 *   BUILDER_KEY_FILE=<export> BUYER_KEY_FILE=<export> npx tsx scripts/test-buy.ts
 *
 * Le kit tourne dans un dossier sous le projet (pour trouver ses paquets) et un
 * HOME temporaire : rien n'est ecrit dans le vrai ~/.xsignals.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { AccountAddress, signMessage } from "@concordium/web-sdk";
import { accountFromExport, sendContractUpdate, type BuiltUpdate } from "../src/lib/chain";
import { callTool as concordium } from "../src/lib/concordium-mcp";

const B = process.env.BASE_URL ?? "http://localhost:3000";
const builder = accountFromExport(process.env.BUILDER_KEY_FILE ?? "");
const BUYER_EXPORT = process.env.BUYER_KEY_FILE ?? "";
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, extra = "") => {
  c ? pass++ : fail++;
  console.log(`  ${c ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
};
/**
 * Le serveur de dev ferme les connexions inactives au bout de 5 s ; apres une
 * etape longue (une emission dans un sous-processus), la connexion reutilisee
 * est deja fermee. Une seconde tentative suffit.
 */
async function fetch(url: string | URL, init?: RequestInit): Promise<Response> {
  try {
    return await globalThis.fetch(url, init);
  } catch (e) {
    if (!/ECONNRESET|fetch failed/.test(String((e as { cause?: unknown }).cause ?? e))) throw e;
    return globalThis.fetch(url, init);
  }
}
async function tool(name: string, args: Record<string, unknown> = {}) {
  const r = await (await fetch(`${B}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json();
  const text: string = r.result?.content?.[0]?.text ?? "";
  return { isError: !!r.result?.isError, text, json: (() => { try { return JSON.parse(text.slice(Math.max(0, text.indexOf("{")))); } catch { return null; } })() };
}
const codeOf = (text: string) => text.slice(text.indexOf("\n\n") + 2);
const P = Math.round(((await (await fetch(`${B}/api/price`)).json()) as { price: number }).price);

// --- 1. un builder met un agent en vente -----------------------------------------
const agent = `buy-${randomBytes(2).toString("hex")}`;
const home = mkdtempSync(join(tmpdir(), "xsignals-home-"));
const work = mkdtempSync(join(process.cwd(), ".tmp-buyer-"));
const env = { ...process.env, HOME: home, USERPROFILE: home };
const node = (file: string, args: string[] = []) => execFileSync("node", [file, ...args], { cwd: work, env, encoding: "utf8" }).trim();
console.log(`\n  builder : agent ${agent}`);
writeFileSync(join(work, "kg.mjs"), codeOf((await tool("xsignals_keygen", { agent })).text));
const signingKey = node("kg.mjs").split("\n").pop()!;
const start = await tool("xsignals_build_start", {
  agent, name: "Buy Test", description: "Buyer-side end-to-end test agent.", signingKey, timeframe: "1h",
  orderType: "market", staleAtTargetPct: 50, staleAtStopPct: 50, perSignalCcd: "1", perMonthCcd: "2",
});
const id = start.json.id as string;
const signature = await signMessage(AccountAddress.fromBase58(builder.address), start.json.messageTheyWillSign, builder.sign);
await fetch(`${B}/api/build/${id}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: builder.address, signature }) });
let st = await tool("xsignals_build_status", { id });
for (const t0 = Date.now(); st.json?.status === "provisioning" && Date.now() - t0 < 300_000; st = await tool("xsignals_build_status", { id })) await new Promise((r) => setTimeout(r, 4000));
ok(st.json?.status === "done", "agent construit", `token ${st.json?.tokenId}`);
writeFileSync(join(work, "emit.mjs"), codeOf((await tool("xsignals_integration", { agent })).text));
execFileSync("node", ["--input-type=module", "-e", `import { emit } from "./emit.mjs"; await emit({ direction: "LONG", entry: ${P}, stopLoss: ${Math.round(P * 0.97)}, takeProfit: ${Math.round(P * 1.05)}, confidence: 0.6 });`], { cwd: work, env });
ok(true, "un vrai signal est en vente");

// --- 2. l'acheteur le trouve et le verifie, par le MCP ---------------------------
console.log("\n  acheteur : MCP");
const names = ((await (await fetch(`${B}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })).json()).result.tools as { name: string }[]).map((t) => t.name);
ok(["xsignals_find_agents", "xsignals_check_agent", "xsignals_buyer_setup", "xsignals_buyer_kit"].every((n) => names.includes(n)), "les 4 outils acheteur sont la");
const found = await tool("xsignals_find_agents", { forSaleOnly: true });
ok(found.json?.agents?.some((a: { id: string; forSaleNow: boolean }) => a.id === agent && a.forSaleNow), "find_agents -> l'agent, signal en vente");
const checked = await tool("xsignals_check_agent", { agent });
ok(checked.json?.trust?.ok === true, "check_agent -> carte intacte, humain verifie, badge", JSON.stringify(checked.json?.trust?.checks));

// --- 3. installation chez l'acheteur ----------------------------------------------
writeFileSync(join(work, "setup.mjs"), codeOf((await tool("xsignals_buyer_setup")).text));
const setup = JSON.parse(node("setup.mjs", [BUYER_EXPORT, "0.5", "20", "5"]));
ok(setup.ok && !JSON.stringify(setup).includes("signKey"), "setup -> compte payeur, plafonds, aucune cle affichee", setup.payingAccount?.slice(0, 12));
writeFileSync(join(work, "xsignals-buy.mjs"), codeOf((await tool("xsignals_buyer_kit")).text));
const check = JSON.parse(node("xsignals-buy.mjs", ["--check", agent]));
ok(check.trust?.ok === true && check.forSaleNow === true, "kit --check -> ok, rien paye");

// --- 4. les plafonds tiennent -------------------------------------------------------
const capped = JSON.parse(node("xsignals-buy.mjs", ["--buy", agent]));
ok(capped.status === "over_budget" && /above your cap/.test(capped.reason), "prix 1 CCD, plafond 0.5 -> over_budget, rien signe", capped.reason);

// --- 5. l'achat ---------------------------------------------------------------------
console.log("\n  acheteur : achat reel");
node("setup.mjs", [BUYER_EXPORT, "2", "20", "5"]);
const bought = JSON.parse(node("xsignals-buy.mjs", ["--buy", agent]));
ok(bought.status === "bought" && bought.verified === true, "achat -> signal livre, sceau verifie localement", `${bought.signal?.direction} ${bought.signal?.entry}`);
ok(bought.paidCcd === 1 && bought.access?.kind === "single", "paye exactement le prix, au builder", `tx ${String(bought.access?.transaction).slice(0, 14)}...`);

// --- 6. l'abonnement ----------------------------------------------------------------
const sub = JSON.parse(node("xsignals-buy.mjs", ["--subscribe", agent]));
ok(sub.status === "subscribed" && sub.paidCcd === 2, "abonnement -> paye une fois", sub.expiresAt);
const again = JSON.parse(node("xsignals-buy.mjs", ["--buy", agent]));
ok(again.status === "bought" && again.paidCcd === 0 && again.access?.kind === "subscription", "achat suivant -> gratuit, par l'abonnement");

// --- menage ---------------------------------------------------------------------------
const built = await concordium<BuiltUpdate>("build_revoke", { token_id: Number(st.json.tokenId), reason: "test", sender: builder.address });
await sendContractUpdate(builder, built);
rmSync(work, { recursive: true, force: true });
console.log(`\n  ${pass}/${pass + fail} attendus\n`);
process.exitCode = fail ? 1 : 0;
