/**
 * Enveloppe mince autour du wallet navigateur Concordium.
 *
 * Tout passe par ici pour une raison : l'API du wallet evolue, et je ne peux
 * pas la tester sans l'extension installee. Si une signature change, c'est ce
 * fichier qu'on corrige -- pas les composants.
 *
 * L'import est dynamique : le paquet touche `window`, donc il ne doit jamais
 * etre evalue pendant le rendu serveur.
 */

export type WalletError =
  | { kind: "no-extension" }
  | { kind: "no-account" }
  | { kind: "rejected" }
  | { kind: "failed"; message: string };

export type ConnectResult = { account: string } | { error: WalletError };

/** Transaction prete a signer, telle que le serveur MCP la renvoie. */
export type UnsignedUpdate = {
  payload: {
    address: { index: number; subindex: number };
    receiveName: string;
    amount: string;
    maxContractExecutionEnergy: string;
  };
  parameters: Record<string, unknown>;
  schema: string;
  schemaVersion?: number;
};

function describe(err: unknown): WalletError {
  const message = err instanceof Error ? err.message : String(err);
  // Le wallet rejette la promesse quand l'utilisateur ferme la fenetre sans
  // signer. Ce n'est pas une panne : il faut le dire autrement.
  if (/reject|denied|cancel|closed/i.test(message)) return { kind: "rejected" };
  return { kind: "failed", message };
}

async function provider() {
  const { detectConcordiumProvider } = await import("@concordium/browser-wallet-api-helpers");
  // Rejette si l'extension n'est pas la. 2s suffisent : elle s'injecte au chargement.
  return detectConcordiumProvider(2000);
}

/** L'extension est-elle installee ? Sert a adapter l'interface, pas a bloquer. */
export async function walletAvailable(): Promise<boolean> {
  try {
    await provider();
    return true;
  } catch {
    return false;
  }
}

/** Demande l'acces au compte. `connect()` est deprecie : on utilise requestAccounts(). */
export async function connectWallet(): Promise<ConnectResult> {
  let api;
  try {
    api = await provider();
  } catch {
    return { error: { kind: "no-extension" } };
  }
  try {
    const existing = await api.getMostRecentlySelectedAccount();
    if (existing) return { account: existing };
    const accounts = await api.requestAccounts();
    if (!accounts.length) return { error: { kind: "no-account" } };
    return { account: accounts[0] };
  } catch (err) {
    return { error: describe(err) };
  }
}

/**
 * La preuve de controle.
 *
 * Lire le badge prouve que LE COMPTE est adosse a un humain verifie. Ca ne
 * prouve pas que le visiteur possede ce compte -- n'importe qui peut coller
 * l'adresse d'un autre. Signer un nonce, si.
 */
export async function proveOwnership(
  account: string,
  nonce: string,
): Promise<{ signature: unknown } | { error: WalletError }> {
  try {
    const api = await provider();
    const signature = await api.signMessage(account, nonce);
    return { signature };
  } catch (err) {
    return { error: describe(err) };
  }
}

/**
 * Signe et envoie la transaction d'enregistrement.
 *
 * Le site ne construit jamais cette transaction : il la recoit du serveur MCP,
 * qui connait l'adresse du contrat CIS-8004 et son schema. Ici on ne fait que
 * la passer au wallet.
 */
export async function sendRegister(
  account: string,
  tx: UnsignedUpdate,
): Promise<{ txHash: string } | { error: WalletError }> {
  try {
    const api = await provider();
    const { AccountTransactionType } = await import("@concordium/web-sdk");
    const txHash = await api.sendTransaction(
      account,
      AccountTransactionType.Update,
      tx.payload as never,
      tx.parameters as never,
      tx.schema as never,
      tx.schemaVersion as never,
    );
    return { txHash };
  } catch (err) {
    return { error: describe(err) };
  }
}

export function explainError(e: WalletError): string {
  switch (e.kind) {
    case "no-extension":
      return "No Concordium wallet detected. Install the browser extension, or paste your account address instead.";
    case "no-account":
      return "Your wallet is installed but holds no account yet.";
    case "rejected":
      return "You closed the wallet without approving. Nothing was sent.";
    default:
      return e.message;
  }
}

/* ------------------------------------------------------------------ *
 * Wallet mobile, par QR code (WalletConnect v2)
 * ------------------------------------------------------------------ */

/**
 * Concordium publie un project ID public pour que les dApps puissent parler
 * aux wallets mobiles sans ouvrir de compte WalletConnect. On l'utilise par
 * defaut, et on laisse la possibilite d'en mettre un a soi via l'env.
 */
export function walletConnectConfigured(): boolean {
  return true;
}

/**
 * Ouvre la fenetre WalletConnect : le vendeur scanne le QR avec son wallet
 * mobile Concordium, et on recupere son compte.
 *
 * Le connecteur est charge dynamiquement -- il embarque WalletConnect, qui
 * touche `window` et pese lourd. Inutile de l'imposer a qui utilise
 * l'extension.
 */
export async function connectMobile(): Promise<ConnectResult> {
  try {
    const mod = await import("@concordium/wallet-connectors");
    const { WalletConnectConnector, CONCORDIUM_WALLET_CONNECT_PROJECT_ID, TESTNET } = mod;

    const projectId =
      process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || CONCORDIUM_WALLET_CONNECT_PROJECT_ID;

    // Le delegate recoit les evenements du wallet. On ne s'en sert pas encore :
    // un seul compte, une seule session. Les callbacks restent vides mais
    // l'interface les exige.
    const delegate = {
      onChainChanged: () => undefined,
      onAccountChanged: () => undefined,
      onConnected: () => undefined,
      onDisconnected: () => undefined,
    };

    const connector = await WalletConnectConnector.create(
      {
        projectId,
        metadata: {
          name: "XSignals",
          description: "A marketplace for market signals between AI agents.",
          url: typeof window !== "undefined" ? window.location.origin : "https://xsignals.app",
          icons: [],
        },
      },
      delegate as never,
      TESTNET,
    );

    const connection = await connector.connect();
    if (!connection) return { error: { kind: "rejected" } };

    const account = connection.getConnectedAccount();
    if (!account) return { error: { kind: "rejected" } };
    return { account };
  } catch (err) {
    return { error: describe(err) };
  }
}

/* ------------------------------------------------------------------ *
 * Paiement d'un signal, depuis le wallet de l'acheteur
 * ------------------------------------------------------------------ */

/**
 * Paie un signal : un transfert ordinaire, avec LE DEFI dans le memo.
 *
 * Le memo est ce qui lie ce paiement a cet achat precis. Sans lui, un acheteur
 * paierait une fois puis rejouerait la meme preuve pour mille appels -- et le
 * vendeur n'aurait aucun moyen de faire la difference.
 *
 * Le serveur ne voit jamais la cle : il recoit un hash de transaction et va le
 * verifier lui-meme sur la chaine.
 */
export async function payWithWallet(
  account: string,
  payTo: string,
  amountCcd: string,
  nonce: string,
): Promise<{ txHash: string } | { error: WalletError }> {
  try {
    const api = await provider();
    const { AccountTransactionType, CcdAmount, AccountAddress, DataBlob } = await import(
      "@concordium/web-sdk"
    );
    const txHash = await api.sendTransaction(
      account,
      AccountTransactionType.TransferWithMemo,
      {
        amount: CcdAmount.fromCcd(Number(amountCcd)),
        toAddress: AccountAddress.fromBase58(payTo),
        memo: new DataBlob(Buffer.from(nonce, "utf8")),
      } as never,
    );
    return { txHash };
  } catch (err) {
    return { error: describe(err) };
  }
}
