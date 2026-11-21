import { readFileSync } from "node:fs";
import {
  AccountAddress,
  AccountTransactionType,
  buildAccountSigner,
  CcdAmount,
  ConcordiumGRPCWebClient,
  ContractAddress,
  ContractEvent,
  DataBlob,
  Energy,
  getAccountTransactionHash,
  parseWallet,
  Parameter,
  ReceiveName,
  SequenceNumber,
  signTransaction,
  TransactionExpiry,
  TransactionHash,
  type AccountTransaction,
} from "@concordium/web-sdk";
import { getConcordiumGrpcUrl, parseGrpcUrl } from "@x402/concordium";
import { NETWORK } from "./x402";

/**
 * Ecrire sur Concordium depuis le serveur.
 *
 * Deux usages, deux comptes :
 *   - la PLATEFORME grave les empreintes des vendeurs (RegisterData) et paie
 *     les frais. Le vendeur n'a ni CCD ni transaction a envoyer.
 *   - un PROPRIETAIRE d'agent signe ses propres operations de registre
 *     (register, setAgentURI...). Ici uniquement pour nos agents de demo, dont
 *     on detient l'export. Un vrai vendeur signe depuis son wallet.
 */

export function grpcClient(): ConcordiumGRPCWebClient {
  const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(NETWORK));
  return new ConcordiumGRPCWebClient(`https://${host}`, port, { timeout: 20_000 });
}

export type Account = { address: string; sign: ReturnType<typeof buildAccountSigner> };

export function accountFromExport(path: string): Account {
  const wallet = parseWallet(readFileSync(path, "utf8"));
  return { address: wallet.value.address, sign: buildAccountSigner(wallet) };
}

/** Le compte qui grave les empreintes. */
export function platformAccount(): Account {
  // Sur Vercel il n'y a pas de fichier : l'export est passe en variable
  // (son contenu JSON, ou ce contenu en base64).
  const inline = process.env.CCD_PLATFORM_KEY_JSON ?? "";
  if (inline) {
    const json = inline.trim().startsWith("{") ? inline : Buffer.from(inline, "base64").toString("utf8");
    const wallet = parseWallet(json);
    return { address: wallet.value.address, sign: buildAccountSigner(wallet) };
  }
  const file = process.env.CCD_PLATFORM_KEY_FILE ?? "";
  if (!file) throw new Error("CCD_PLATFORM_KEY_FILE absent : aucun compte pour graver les empreintes");
  return accountFromExport(file);
}

export function platformConfigured(): boolean {
  return !!(process.env.CCD_PLATFORM_KEY_JSON || process.env.CCD_PLATFORM_KEY_FILE);
}

/** Signe, envoie, attend la finalisation. Renvoie le hash et le resume. */
async function submit(account: Account, type: AccountTransactionType, payload: AccountTransaction["payload"]) {
  const client = grpcClient();
  const sender = AccountAddress.fromBase58(account.address);
  const { nonce } = await client.getNextAccountNonce(sender);

  const transaction: AccountTransaction = {
    header: { sender, nonce: SequenceNumber.create(nonce.value), expiry: TransactionExpiry.futureMinutes(5) },
    payload,
    type,
  };
  const signature = await signTransaction(transaction, account.sign);
  const hash = await client.sendAccountTransaction(transaction, signature);

  // Finalise = irreversible. Avant ca, la transaction peut encore disparaitre.
  const outcome = await client.waitForTransactionFinalization(hash, 90_000);
  const summary = outcome.summary as { type?: string; transactionType?: string; rejectReason?: unknown };
  if (summary.transactionType === "failed" || summary.rejectReason) {
    throw new Error(`transaction rejetee : ${JSON.stringify(summary.rejectReason ?? summary)}`);
  }
  return { txHash: TransactionHash.toHexString(hash), summary: outcome.summary };
}

/**
 * Grave une empreinte. RegisterData est fait pour ca : une donnee arbitraire
 * (256 octets max), horodatee par le consensus, immuable, sans contrat a
 * deployer. On prefixe pour qu'un lecteur reconnaisse nos ancrages.
 */
export async function anchorCommitment(commitment: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(commitment)) throw new Error("empreinte invalide");
  const data = new DataBlob(Buffer.from(`xsignals:v1:${commitment}`, "utf8"));
  const { txHash } = await submit(platformAccount(), AccountTransactionType.RegisterData, { data } as never);
  return txHash;
}

// ---------------------------------------------------------------------------
// Virements de la plateforme (reversements aux vendeurs)
// ---------------------------------------------------------------------------

/** Duree de validite d'un virement : passe ce delai, il ne peut plus jamais etre inclus. */
export const TRANSFER_EXPIRY_MINUTES = 5;

export type PreparedTransfer = {
  hash: string;
  send: () => Promise<void>;
};

/**
 * Prepare et signe un virement, SANS l'envoyer, et donne son hash.
 *
 * C'est ce qui empeche le double paiement : on ecrit le hash d'abord, on
 * envoie ensuite. Si le serveur tombe entre les deux, la tentative suivante
 * interroge la chaine sur ce hash au lieu de renvoyer a l'aveugle.
 */
export async function prepareTransfer(to: string, microCcd: string, memo: string): Promise<PreparedTransfer> {
  const account = platformAccount();
  const client = grpcClient();
  const sender = AccountAddress.fromBase58(account.address);
  const { nonce } = await client.getNextAccountNonce(sender);

  const transaction: AccountTransaction = {
    header: {
      sender,
      nonce: SequenceNumber.create(nonce.value),
      expiry: TransactionExpiry.futureMinutes(TRANSFER_EXPIRY_MINUTES),
    },
    payload: {
      amount: CcdAmount.fromMicroCcd(BigInt(microCcd)),
      toAddress: AccountAddress.fromBase58(to),
      memo: new DataBlob(Buffer.from(memo, "utf8")),
    } as never,
    type: AccountTransactionType.TransferWithMemo,
  };
  const signature = await signTransaction(transaction, account.sign);
  return {
    hash: getAccountTransactionHash(transaction, signature),
    send: async () => {
      const sent = await client.sendAccountTransaction(transaction, signature);
      await client.waitForTransactionFinalization(sent, 90_000);
    },
  };
}

/**
 * Ou en est une transaction.
 *   absent     : jamais vue par le noeud (pas encore, ou jamais envoyee)
 *   pending    : recue ou incluse, pas encore finalisee
 *   success    : finalisee et executee
 *   failed     : finalisee mais rejetee -- l'argent n'a pas bouge
 */
export async function txState(hash: string): Promise<"absent" | "pending" | "success" | "failed"> {
  let status;
  try {
    status = await grpcClient().getBlockItemStatus(TransactionHash.fromHexString(hash));
  } catch (err) {
    // Le noeud repond NOT_FOUND dans `code`, avec un message encode en URL
    // ("transaction%20not%20found."). On lit le code, pas le texte.
    const code = (err as { code?: string }).code;
    const message = decodeURIComponent(err instanceof Error ? err.message : String(err));
    if (code === "NOT_FOUND" || /not found/i.test(message)) return "absent";
    throw err;
  }
  if (status.status !== "finalized") return "pending";
  const summary = status.outcome.summary as { transactionType?: string; rejectReason?: unknown };
  return summary.transactionType === "failed" || summary.rejectReason ? "failed" : "success";
}

/** La transaction preparee par un outil `build_*` du MCP Concordium. */
export type BuiltUpdate = {
  contract_address: { index: number; subindex: number };
  receive_name: string;
  parameter_hex: string;
  suggested_energy: number;
};

function updatePayload(built: BuiltUpdate) {
  return {
    amount: CcdAmount.zero(),
    address: ContractAddress.create(built.contract_address.index, built.contract_address.subindex),
    receiveName: ReceiveName.fromString(built.receive_name),
    message: Parameter.fromHexString(built.parameter_hex),
    maxContractExecutionEnergy: Energy.create(built.suggested_energy),
  };
}

export async function sendContractUpdate(account: Account, built: BuiltUpdate) {
  return submit(account, AccountTransactionType.Update, updatePayload(built) as never);
}

/**
 * Comme prepareTransfer, pour un appel de contrat : signe, donne le hash,
 * n'envoie qu'a la demande. Pour les operations qu'on ne doit JAMAIS faire
 * deux fois (frapper un agent), on ecrit le hash avant d'envoyer.
 */
export async function prepareContractUpdate(account: Account, built: BuiltUpdate): Promise<PreparedTransfer> {
  const client = grpcClient();
  const sender = AccountAddress.fromBase58(account.address);
  const { nonce } = await client.getNextAccountNonce(sender);
  const transaction: AccountTransaction = {
    header: {
      sender,
      nonce: SequenceNumber.create(nonce.value),
      expiry: TransactionExpiry.futureMinutes(TRANSFER_EXPIRY_MINUTES),
    },
    payload: updatePayload(built) as never,
    type: AccountTransactionType.Update,
  };
  const signature = await signTransaction(transaction, account.sign);
  return {
    hash: getAccountTransactionHash(transaction, signature),
    send: async () => {
      const sent = await client.sendAccountTransaction(transaction, signature);
      await client.waitForTransactionFinalization(sent, 90_000);
    },
  };
}

/**
 * Le token_id frappe par une transaction `register`, lu dans son evenement.
 *
 * On ne passe pas par l'indexeur (agents_by_owner) : il peut avoir des blocs de
 * retard, et deux frappes simultanees y seraient indiscernables. L'evenement
 * CIS-2 Mint, lui, est dans la transaction : tag 0xfe, puis le token_id
 * prefixe de sa longueur (u64 little-endian pour CIS-8004).
 */
export async function mintedTokenId(hash: string): Promise<string> {
  const status = await grpcClient().getBlockItemStatus(TransactionHash.fromHexString(hash));
  if (status.status !== "finalized") throw new Error("transaction pas encore finalisee");
  const events = (status.outcome.summary as { events?: { events?: ContractEvent.Type[] }[] }).events ?? [];
  for (const e of events.flatMap((x) => x.events ?? []).map((x) => ContractEvent.toHexString(x))) {
    if (!e.startsWith("fe")) continue;
    const len = parseInt(e.slice(2, 4), 16);
    const bytes = Buffer.from(e.slice(4, 4 + len * 2), "hex");
    if (len === 8) return bytes.readBigUInt64LE(0).toString();
    return BigInt(`0x${Buffer.from(bytes).reverse().toString("hex") || "0"}`).toString();
  }
  throw new Error(`aucun evenement de frappe dans ${hash}`);
}
