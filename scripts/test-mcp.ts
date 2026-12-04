/**
 * Le MCP XSignals de bout en bout, sur le VRAI testnet, en jouant l'assistant
 * du builder : chaque script fourni par le MCP est reellement execute, en Node
 * puis en Python, dans un dossier temporaire (HOME detourne : rien n'est ecrit
 * dans le vrai ~/.xsignals).
 *
 *   CCD_PLATFORM_KEY_FILE=<export> XSIGNALS_PAYMENTS=mock npm run dev
 *   CCD_PLATFORM_KEY_FILE=<export> npx tsx scripts/test-mcp.ts
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { AccountAddress, signMessage } from "@concordium/web-sdk";
import { accountFromExport, sendContractUpdate, type BuiltUpdate } from "../src/lib/chain";
import { callTool as concordium } from "../src/lib/concordium-mcp";

const B = process.env.BASE_URL ?? "http://localhost:3000";
// Le prix de reference du moment : un signal doit etre un trade possible.
const P = Math.round(((await (await fetch(`${B}/api/price`)).json()) as { price: number }).price);

const wallet = accountFromExport(process.env.BUILDER_KEY_FILE ?? process.env.CCD_PLATFORM_KEY_FILE ?? "");
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, extra = "") => {
  c ? pass++ : fail++;
  console.log(`  ${c ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
};

let rpcId = 1;
async function rpc(method: string, params?: unknown) {
  const res = await fetch(`${B}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }),
  });
  return (await res.json()) as { result?: any; error?: { message: string } };
}
async function tool(name: string, args: Record<string, unknown>) {
  const r = await rpc("tools/call", { name, arguments: args });
  const text: string = r.result?.content?.[0]?.text ?? r.error?.message ?? "";
  return { isError: !!r.result?.isError || !!r.error, text, json: (() => { try { return JSON.parse(text.slice(Math.max(0, text.indexOf("{")))); } catch { return null; } })() };
}
/** Le code apres l'en-tete d'explication (separe par une ligne vide). */
const codeOf = (text: string) => text.slice(text.indexOf("\n\n") + 2);

// --- protocole ---------------------------------------------------------------
console.log("\n  protocole MCP");
const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
ok(init.result?.serverInfo?.name === "xsignals" && init.result?.instructions?.includes("xsignals_keygen"), "initialize -> serverInfo + mode d'emploi");
ok((await fetch(`${B}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) })).status === 202, "notification -> 202");
const names = ((await rpc("tools/list")).result?.tools ?? []).map((t: { name: string }) => t.name);
ok(names.length === 9, "tools/list -> 9 outils", names.join(", "));
ok((await tool("xsignals_build_start", { agent: "eth-trend-pullback", name: "x", description: "x", signingKey: "ed25519:bad" })).isError, "erreur de saisie -> resultat en erreur lisible");

for (const lang of ["node", "python"] as const) {
  const agent = `mcp-${lang.slice(0, 2)}-${randomBytes(2).toString("hex")}`;
  const home = mkdtempSync(join(tmpdir(), "xsignals-home-"));
  const work = mkdtempSync(join(tmpdir(), "xsignals-bot-"));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const run = (file: string, args: string[] = []) =>
    execFileSync(lang === "node" ? "node" : "python", [file, ...args], { cwd: work, env, encoding: "utf8" }).trim();
  console.log(`\n  ${lang} : agent ${agent}`);

  // 1. la cle, generee "chez le builder"
  const kg = await tool("xsignals_keygen", { agent, language: lang });
  const kgFile = lang === "node" ? "xsignals-keygen.mjs" : "xsignals_keygen.py";
  writeFileSync(join(work, kgFile), codeOf(kg.text));
  const signingKey = run(kgFile).split("\n").pop()!;
  ok(/^ed25519:[A-Za-z0-9+/]{43}=$/.test(signingKey), "keygen execute localement -> cle publique", signingKey.slice(0, 24) + "...");
  let refused = false;
  try { run(kgFile); } catch { refused = true; }
  ok(refused, "keygen relance -> refuse d'ecraser la cle");

  // 2. le build
  const start = await tool("xsignals_build_start", {
    agent, name: `MCP ${lang}`, description: "MCP end-to-end test agent.", signingKey, perSignalCcd: "2", perMonthCcd: "30",
    // Node en market, Python en limit : les deux executions de bout en bout.
    timeframe: "1h",
    // Node declare un backtest, Python non : les deux affichages.
    ...(lang === "node" ? { backtest: { trades: 68, periodDays: 180, winRatePct: 41.18, avgR: 0.13, sharpe: 1.12, maxDrawdownPct: 8.96, feesIncluded: true } } : {}),
    orderType: lang === "node" ? "market" : "limit", staleAtTargetPct: 30, staleAtStopPct: lang === "node" ? 50 : 40,
  });
  ok(!start.isError && /\/connect\/[0-9a-f]{32}$/.test(start.json?.connectUrl ?? ""), "build_start -> lien a donner au builder");
  const id = start.json.id as string;
  // Le builder ouvre le lien et signe : la page poste la signature du wallet.
  const signature = await signMessage(AccountAddress.fromBase58(wallet.address), start.json.messageTheyWillSign, wallet.sign);
  const conf = await fetch(`${B}/api/build/${id}/confirm`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: wallet.address, signature }),
  });
  ok(conf.status === 202, "signature du wallet acceptee");

  let st = await tool("xsignals_build_status", { id });
  const t0 = Date.now();
  while (st.json?.status === "provisioning" && Date.now() - t0 < 6 * 60_000) {
    await new Promise((r) => setTimeout(r, 4000));
    st = await tool("xsignals_build_status", { id });
  }
  ok(st.json?.status === "done", "build_status -> done", `token ${st.json?.tokenId} en ${Math.round((Date.now() - t0) / 1000)} s`);

  // 3. l'emetteur, branche "dans le bot"
  const integ = await tool("xsignals_integration", { agent, language: lang });
  const emFile = lang === "node" ? "xsignals-emit.mjs" : "xsignals_emit.py";
  writeFileSync(join(work, emFile), codeOf(integ.text));
  const dry = JSON.parse(run(emFile, ["--test"]));
  ok(dry.ok === true && dry.dryRun === true, "emetteur --test -> verifie par XSignals, rien stocke");

  const live =
    lang === "node"
      ? execFileSync("node", ["--input-type=module", "-e",
          `import { emit } from "./xsignals-emit.mjs"; console.log(JSON.stringify(await emit({ direction: "SHORT", entry: ${P}, stopLoss: ${P + 50}, takeProfit: ${P - 100}, confidence: 0.7 })));`],
          { cwd: work, env, encoding: "utf8" })
      : execFileSync("python", ["-c",
          // Un limit SHORT au-dessus du marche, en flottants entiers expres : 1640.0 doit partir comme 1640.
          `import json, xsignals_emit as x; L = ${Math.round(P * 1.004)}; print(json.dumps(x.emit("SHORT", float(L), float(L + 50), float(L - 100), 0.7)))`],
          { cwd: work, env, encoding: "utf8" });
  const sealed = JSON.parse(live.trim());
  ok(/^[0-9a-f]{64}$/.test(sealed.commitment ?? ""), "premier vrai signal scelle", sealed.commitment?.slice(0, 16));

  // 4. l'agent, vu comme les acheteurs le voient
  const ag = await tool("xsignals_agent", { agent });
  ok(ag.json?.identity === "verified" && ag.json?.pricing?.perSignalCcd === "2", "xsignals_agent -> identite verifiee, prix");
  ok(ag.json?.status?.live === true && ag.json?.status?.total === 1, "xsignals_agent -> signal en cours visible");
  const offer = await fetch(`${B}/api/agents/${agent}/signal`);
  ok(offer.status === 402, "le signal est en vente -> 402");
  const page = (await (await fetch(`${B}/agents/${agent}`)).text()).replace(/<!-- -->/g, "");
  ok(page.includes("· ETH · 1h") && (lang === "node" ? page.includes("backtest (declared)") && page.includes("41.18%") : page.includes("No backtest declared")),
    "page agent : titre, et backtest declare (ou son absence)");

  // menage
  const built = await concordium<BuiltUpdate>("build_revoke", { token_id: Number(st.json.tokenId), reason: "test", sender: wallet.address });
  await sendContractUpdate(wallet, built);
}

console.log(`\n  ${pass}/${pass + fail} attendus\n`);
process.exitCode = fail ? 1 : 0;
