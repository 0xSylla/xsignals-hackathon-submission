import { findAgents } from "../src/lib/registry";
try {
  await findAgents("");
  console.log("  registre lisible en mode chain");
} catch (e) {
  console.log("  registre en mode chain ->", e instanceof Error ? e.message.split("\n")[0] : e);
}
