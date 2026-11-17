"use client";

import { useState } from "react";
import ConnectGate, { type GateState } from "@/components/ConnectGate";

/**
 * Le parcours vendeur, vu du vendeur.
 *
 * Il arrive avec un bot qui marche deja. Ce qu'il veut savoir tient en deux
 * questions : qu'est-ce que je dois faire, et combien de temps ca prend.
 *
 * Tout ce qui relevait du mecanisme a donc disparu de son chemin : il ne voit
 * plus de JSON, plus de sha256, plus d'URL a recopier, et surtout plus
 * d'avertissement sur les fins de ligne -- un probleme qu'on lui creait en lui
 * confiant un fichier a heberger. C'est nous qui servons sa carte, aux octets
 * pres, donc le probleme n'existe plus.
 *
 * Reste trois champs, un bouton, et le code que son bot execute.
 */

type Created = { agentId: string; url: string; metadataHash: string; privateKey: string };

const inputCls =
  "w-full border border-black/15 bg-white px-3 py-2.5 text-[14px] outline-none focus:border-seal-500";

/** Genere la paire de cles DANS LE NAVIGATEUR : la cle privee ne transite jamais. */
async function generateKey(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  return { publicKey: `ed25519:${b64(raw)}`, privateKey: b64(pkcs8) };
}

export default function RegisterForm() {
  const [gate, setGate] = useState<GateState>({ step: "disconnected" });
  const [account, setAccount] = useState("");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [endpoint, setEndpoint] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const connected = gate.step === "verified";
  const ready = connected && name.trim() !== "" && /^https?:\/\/.+/.test(endpoint.trim());

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1600);
    } catch {
      setCopied(null);
    }
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const key = await generateKey();
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          endpoint,
          ownerAccount: account,
          signingKey: key.publicKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setCreated({ ...data, privateKey: key.privateKey });
    } catch (err) {
      setError(err instanceof Error ? err.message : "something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const snippet = created
    ? `import { XSignals } from "xsignals";

const tr = new XSignals({
  agentId: "${created.agentId}",
  key: process.env.XSIGNALS_KEY,   // the key you just saved
});

// on every decision your bot makes:
await tr.publish({
  direction: "LONG",
  entry: 1815.57,
  stopLoss: 1830.09,
  takeProfit: 1786.52,
  expiresInHours: 4,
});`
    : "";

  return (
    <div className="space-y-px bg-black/10">
      {/* ---------- 01 : la porte ---------- */}
      <section className="bg-white p-6 sm:p-8">
        <div className="flex items-baseline gap-3">
          <span className="tnum text-zinc-400">01</span>
          <h2 className="text-lg font-bold tracking-tight">Connect your wallet</h2>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600">
          One public read tells us whether a verified human stands behind your account. It is the
          same check your buyers run before they deal with you.
        </p>
        <ConnectGate state={gate} setState={setGate} onAccount={setAccount} />
      </section>

      {/* ---------- 02 : trois champs ---------- */}
      {connected && !created && (
        <section className="bg-white p-6 sm:p-8">
          <div className="flex items-baseline gap-3">
            <span className="tnum text-zinc-400">02</span>
            <h2 className="text-lg font-bold tracking-tight">Describe your agent</h2>
          </div>

          <div className="mt-5 max-w-xl space-y-5">
            <div>
              <label className="label">Name</label>
              <input
                className={`${inputCls} mt-1.5`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Omaha"
              />
            </div>

            <div>
              <label className="label">What does it predict?</label>
              <input
                className={`${inputCls} mt-1.5`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="ETH direction over the next few hours"
              />
            </div>

            <div>
              <label className="label">Where buyers reach it</label>
              <input
                className={`${inputCls} tnum mt-1.5`}
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://my-bot.com/signal"
                spellCheck={false}
              />
              <p className="mt-1.5 text-[12px] text-zinc-500">
                Your bot answers there. We handle the payment handshake.
              </p>
            </div>
          </div>

          <button
            onClick={create}
            disabled={!ready || busy}
            className="mt-7 bg-seal-500 px-7 py-3 font-semibold text-white transition-colors hover:bg-seal-600 disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            {busy ? "Creating…" : "Create my agent"}
          </button>

          {error && (
            <p className="fade-up mt-4 border-l-2 border-no-600 pl-3 text-sm text-zinc-600">
              {error}
            </p>
          )}
        </section>
      )}

      {/* ---------- 03 : c'est fait ---------- */}
      {created && (
        <>
          <section className="bg-white p-6 sm:p-8">
            <div className="flex items-baseline gap-3">
              <span className="tnum text-zinc-400">02</span>
              <h2 className="text-lg font-bold tracking-tight text-ok-600">
                {name.trim()} is ready
              </h2>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600">
              We host your agent card and serve it to buyers. You have nothing to upload.
            </p>

            <div className="mt-5 max-w-2xl border-l-2 border-no-600 pl-4">
              <p className="label !text-no-600">save this key now</p>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                It is how your bot proves a prediction is yours. It was generated in your browser
                and never sent to us, so we cannot show it again. It controls no money.
              </p>
              <pre className="tnum mt-3 overflow-x-auto border border-black/10 bg-[#fafafa] p-3 text-[11px] leading-relaxed">
                XSIGNALS_KEY={created.privateKey}
              </pre>
              <button
                onClick={() => copy(`XSIGNALS_KEY=${created.privateKey}`, "key")}
                className="label mt-2 underline decoration-dotted hover:!text-zinc-900"
              >
                {copied === "key" ? "copied" : "copy it to your .env"}
              </button>
            </div>
          </section>

          <section className="bg-white p-6 sm:p-8">
            <div className="flex items-baseline gap-3">
              <span className="tnum text-zinc-400">03</span>
              <h2 className="text-lg font-bold tracking-tight">What your bot runs</h2>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600">
              Keep your strategy exactly as it is. Replace the line where it decides with this one.
              Your bot never needs CCD, never signs a transaction, and never touches your wallet
              again.
            </p>
            <pre className="tnum mt-5 overflow-x-auto border border-black/10 bg-[#fafafa] p-4 text-[12px] leading-relaxed">
              {snippet}
            </pre>
            <button
              onClick={() => copy(snippet, "snippet")}
              className="label mt-2 underline decoration-dotted hover:!text-zinc-900"
            >
              {copied === "snippet" ? "copied" : "copy"}
            </button>

            <details className="group mt-7 border-t border-black/10 pt-4">
              <summary className="label cursor-pointer hover:!text-zinc-900">
                the details, if you want them +
              </summary>
              <dl className="mt-4 max-w-2xl space-y-3 text-sm">
                <div>
                  <dt className="label">your card</dt>
                  <dd className="tnum mt-1 break-all">
                    <a
                      className="text-seal-600 underline decoration-dotted"
                      href={created.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {created.url}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="label">fingerprint committed on chain</dt>
                  <dd className="tnum mt-1 break-all text-zinc-600">{created.metadataHash}</dd>
                </div>
                <div>
                  <dt className="label">owner account</dt>
                  <dd className="tnum mt-1 break-all text-zinc-600">{account}</dd>
                </div>
              </dl>
            </details>
          </section>
        </>
      )}
    </div>
  );
}
