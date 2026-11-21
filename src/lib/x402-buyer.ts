import { readFileSync } from "node:fs";
import { AccountAddress, buildAccountSigner, parseWallet } from "@concordium/web-sdk";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { PaymentRequirements, SchemeNetworkClient } from "@x402/core/types";
import { getConcordiumGrpcUrl, parseGrpcUrl } from "@x402/concordium";
import { ExactConcordiumScheme } from "@x402/concordium/exact/client";
import { PAYMENT_MODE } from "./mode";
import { ccdToMicro, NETWORK } from "./x402";

/**
 * Un agent acheteur, au standard x402.
 *
 * Il signe un transfert dont le sponsor est le facilitateur du vendeur : il
 * n'envoie rien lui-meme et ne paie aucun frais. Il lui faut tout de meme sa
 * propre cle -- ce n'est pas une exigence de x402 mais de la monnaie : rien ne
 * sort d'un compte sans signature.
 *
 * Le plafond par paiement n'est pas une option. Un agent sans plafond paie ce
 * qu'on lui demande, et un vendeur malveillant peut demander n'importe quoi.
 */

/** En mock, le paiement est un objet decrivant ce qui aurait ete paye. */
const mockScheme: SchemeNetworkClient = {
  scheme: "exact",
  async createPaymentPayload(x402Version: number, req: PaymentRequirements) {
    return {
      x402Version,
      payload: { mock: true, sender: "mock-buyer", amount: req.amount, payTo: req.payTo },
    };
  },
};

function chainScheme(): SchemeNetworkClient {
  const file = process.env.XSIGNALS_BUYER_KEY_FILE ?? "";
  if (!file) {
    throw new Error("un agent acheteur a besoin de sa propre cle : XSIGNALS_BUYER_KEY_FILE vers un export de wallet");
  }
  const wallet = parseWallet(readFileSync(file, "utf8"));
  const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(NETWORK));
  return new ExactConcordiumScheme(
    {
      accountAddress: AccountAddress.fromBase58(wallet.value.address),
      signer: buildAccountSigner(wallet),
    },
    { grpcUrl: `${host}:${port}`, useTls: true },
  );
}

/** Le client HTTP x402 de l'agent, avec son plafond. */
export function buyerClient(maxPriceCcd = process.env.XSIGNALS_MAX_PRICE_CCD ?? "5"): x402HTTPClient {
  const core = x402Client.fromConfig({
    schemes: [{ network: NETWORK, client: PAYMENT_MODE === "mock" ? mockScheme : chainScheme() }],
    spendControls: {
      // Le CCD n'est pas un actif "par defaut" du standard (seul USDR l'est) :
      // il faut l'autoriser explicitement, avec un plafond en microCCD.
      allowedAssets: [{ network: NETWORK, asset: "CCD", maxAmountPerPayment: ccdToMicro(maxPriceCcd) }],
    },
  });
  return new x402HTTPClient(core);
}
