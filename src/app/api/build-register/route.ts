import { NextResponse } from "next/server";
import { MODE } from "@/lib/mode";

/**
 * Construit la transaction d'enregistrement d'un agent -- sans jamais la signer.
 *
 * C'est le chemin A : le site ne connait NI l'adresse du contrat CIS-8004 NI
 * son schema. Il demande la transaction au serveur MCP de Concordium, qui les
 * connait, puis la passe au wallet du vendeur. Le wallet signe, et c'est la
 * signature qui met l'agent au registre.
 *
 *   navigateur  ->  ce endpoint  ->  MCP  ->  transaction non signee
 *   navigateur  ->  wallet       ->  signature  ->  token_id
 *
 * Aucune cle ne passe jamais par le serveur.
 */

type Body = { agentUri?: string; metadataHash?: string; ownerAccount?: string };

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "corps JSON invalide" }, { status: 400 });
  }

  const agentUri = body.agentUri?.trim() ?? "";
  const metadataHash = body.metadataHash?.trim() ?? "";
  const ownerAccount = body.ownerAccount?.trim() ?? "";

  // On valide ici plutot que de laisser le wallet echouer avec un message
  // incomprehensible une fois la fenetre de signature ouverte.
  const problems: string[] = [];
  if (!/^https?:\/\/.+/.test(agentUri)) {
    problems.push("agent_uri must be a public http(s) URL — buyers have to fetch it");
  }
  if (!/^[0-9a-f]{64}$/.test(metadataHash)) {
    problems.push("metadata_hash must be 64 hex characters (sha256)");
  }
  if (ownerAccount.length < 20) {
    problems.push("owner_account is missing");
  }
  if (problems.length) {
    return NextResponse.json({ error: problems.join(" · ") }, { status: 400 });
  }

  if (MODE === "chain") {
    // TODO [chain] : appeler l'outil MCP `build_register` avec
    // { agent_uri, metadata_hash_hex, owner_account } et renvoyer tel quel
    // l'Update qu'il retourne (adresse du contrat, receiveName, parametres,
    // schema). Endpoint publie le 19 novembre.
    //
    // A confirmer aux office hours : CIS-8004 est-il UN contrat partage, ou
    // chaque equipe deploie-t-elle le sien ? La reponse change le sens du mot
    // "registre" dans tout le produit.
    return NextResponse.json(
      { error: "build_register not wired yet — the Concordium MCP endpoint opens on 19 Nov" },
      { status: 501 },
    );
  }

  // --- mode mock : meme forme, valeurs factices, rien ne part ---------------
  // La forme compte : c'est elle que sendTransaction attend, donc le jour ou
  // le vrai appel arrive, le navigateur n'a pas une ligne a changer.
  return NextResponse.json({
    mode: MODE,
    simulated: true,
    transaction: {
      payload: {
        address: { index: 10081, subindex: 0 },
        receiveName: "cis8004.register",
        amount: "0",
        maxContractExecutionEnergy: "30000",
      },
      parameters: {
        agent_uri: agentUri,
        metadata_hash: metadataHash,
        owner: ownerAccount,
      },
      schema: "",
    },
  });
}
