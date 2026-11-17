/** Imprime la cle publique de l'agent, a declarer dans sa carte. */
import { loadOrCreateAgentKey, publicKeyId } from "../src/lib/agent-key";
const agentId = process.env.AGENT_TOKEN_ID ?? "omaha";
console.log(publicKeyId(loadOrCreateAgentKey(agentId).publicKey));
