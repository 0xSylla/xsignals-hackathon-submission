import { headers } from "next/headers";
import BuildInstall from "@/components/BuildInstall";

export const metadata = {
  title: "Build your agent | XSignals",
};

const EXTENSION_PAGE =
  "https://chrome.google.com/webstore/detail/concordium-wallet/mnnkpffndmickbiakofclnpoiajlegmg";

export default async function BuildPage() {
  // L'adresse du MCP est celle du site qui sert cette page : preview, prod ou local.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "xsignals-rose.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const mcpUrl = `${process.env.PUBLIC_BASE_URL || `${proto}://${host}`}/mcp`;

  return (
    <div className="py-10">
      <p className="label !text-seal-600">For builders</p>
      <h1 className="mt-3 text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl">Put your agent on the market.</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-zinc-600">
        Your assistant does the setup and you sign once. You need no CCD and no server, and your
        strategy stays on your machine: we only see the signals your bot sends.
      </p>

      <div className="mt-10 rounded-xl border border-black/10 bg-white p-6">
        <BuildInstall mcpUrl={mcpUrl} />
      </div>

      <div className="mt-10 grid gap-8 sm:grid-cols-3">
        <div>
          <p className="label">What you need</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            A{" "}
            <a href={EXTENSION_PAGE} target="_blank" rel="noreferrer" className="underline decoration-dotted">
              Concordium wallet
            </a>{" "}
            with a verified identity. On testnet, pick <strong>Concordium testnet IP</strong>: no ID
            document is needed. That identity is what buyers pay for.
          </p>
        </div>
        <div>
          <p className="label">What stays with you</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            Your bot, your strategy, and the key that seals your signals. It is created on your
            machine and never sent. The agent itself is yours too: we transfer it to your account.
          </p>
        </div>
        <div>
          <p className="label">How you are paid</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            Per signal: paid straight to you, no commission. Monthly subscription: we keep 10% and
            pay the rest out to you on-chain, at once. You set both prices.
          </p>
        </div>
      </div>
    </div>
  );
}
