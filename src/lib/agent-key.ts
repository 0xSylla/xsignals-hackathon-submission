import { generateKeyPairSync, sign, verify, createPublicKey } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * La cle de signature de l'agent.
 *
 * Elle n'a rien a voir avec la cle du wallet Concordium du vendeur. Elle ne
 * controle aucun fonds, ne sait pas signer de transaction, et ne fait qu'une
 * chose : prouver que CET agent est bien l'auteur de CETTE empreinte.
 *
 * Pourquoi c'est important : demander sa cle de wallet a chaque vendeur pour
 * qu'un bot puisse graver des empreintes est une exigence qu'aucun vendeur
 * serieux n'accepte -- et si elle fuite, le voleur herite de son identite
 * verifiee et de son bilan. Ici, une fuite coute des empreintes polluees et se
 * revoque en republiant la carte.
 *
 * Le vendeur n'a donc ni CCD a detenir, ni transaction a envoyer, ni cle de
 * wallet a exporter. XSignals soumet et paie ; le vendeur se contente
 * d'autoriser.
 */

const KEY_FILE = join(process.cwd(), ".data", "agent-key.json");

type StoredKey = { agentId: string; publicKey: string; privateKey: string; createdAt: string };

/** "ed25519:<base64 de la cle publique brute>" -- ce qui va dans l'Agent Card. */
export function publicKeyId(publicKeyPem: string): string {
  const raw = createPublicKey(publicKeyPem).export({ format: "der", type: "spki" });
  // Les 32 derniers octets d'un SPKI ed25519 sont la cle brute.
  return `ed25519:${raw.subarray(raw.length - 32).toString("base64")}`;
}

/** Charge la cle de l'agent, ou en fabrique une au premier lancement. */
export function loadOrCreateAgentKey(agentId: string): StoredKey {
  if (existsSync(KEY_FILE)) {
    const stored = JSON.parse(readFileSync(KEY_FILE, "utf8")) as StoredKey;
    if (stored.agentId === agentId) return stored;
  }

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const stored: StoredKey = {
    agentId,
    publicKey: publicKey.export({ format: "pem", type: "spki" }).toString(),
    privateKey: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
    createdAt: new Date().toISOString(),
  };
  writeFileSync(KEY_FILE, JSON.stringify(stored, null, 2));
  return stored;
}

/**
 * Ce que le vendeur signe.
 *
 * La date vient du VENDEUR, pas du service. L'ecart entre cette date et
 * l'horodatage de la chaine est donc public : un marche qui tarderait a graver
 * une empreinte se voit, et ne peut pas antidater en silence pour un complice.
 */
export function commitMessage(agentId: string, commitment: string, issuedAt: string): string {
  return `xsignals:commit:v1\n${agentId}\n${commitment}\n${issuedAt}`;
}

export function signCommit(
  privateKeyPem: string,
  agentId: string,
  commitment: string,
  issuedAt: string,
): string {
  const msg = Buffer.from(commitMessage(agentId, commitment, issuedAt), "utf8");
  return sign(null, msg, privateKeyPem).toString("base64");
}

/** Verifie une signature contre la cle publique DECLAREE DANS LA CARTE de l'agent. */
export function verifyCommit(
  publicKeyId_: string,
  agentId: string,
  commitment: string,
  issuedAt: string,
  signatureB64: string,
): boolean {
  try {
    if (!publicKeyId_.startsWith("ed25519:")) return false;
    const raw = Buffer.from(publicKeyId_.slice("ed25519:".length), "base64");
    if (raw.length !== 32) return false;

    // On reconstruit un SPKI autour des 32 octets bruts.
    const spki = Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      raw,
    ]);
    const key = createPublicKey({ key: spki, format: "der", type: "spki" });

    const msg = Buffer.from(commitMessage(agentId, commitment, issuedAt), "utf8");
    return verify(null, msg, key, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}
