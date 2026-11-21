"use client";

import { useState } from "react";

/**
 * La page builder tient en trois gestes : installer le MCP, demander a son
 * assistant, signer le lien qu'il donne. Tout le reste se fait dans l'assistant.
 */

type Client = "claude" | "other";

export default function BuildInstall({ mcpUrl }: { mcpUrl: string }) {
  const [client, setClient] = useState<Client>("claude");
  const [copied, setCopied] = useState<string | null>(null);

  const command = `claude mcp add --transport http xsignals ${mcpUrl}`;
  const config = JSON.stringify({ mcpServers: { xsignals: { type: "http", url: mcpUrl } } }, null, 2);
  const ask = "Put my trading bot on XSignals.";

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1600);
    } catch {
      setCopied(null);
    }
  }

  const Copy = ({ text, what }: { text: string; what: string }) => (
    <button
      onClick={() => copy(text, what)}
      className="shrink-0 rounded-md border border-black/15 bg-white px-3 py-1.5 text-[12px] font-semibold hover:bg-black/5"
    >
      {copied === what ? "Copied" : "Copy"}
    </button>
  );

  return (
    <ol className="space-y-8">
      <li className="grid gap-3 sm:grid-cols-[48px_1fr]">
        <span className="tnum text-zinc-400">01</span>
        <div>
          <p className="font-semibold">Install XSignals in your assistant</p>
          <div className="mt-3 inline-flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist">
            {(["claude", "other"] as const).map((c) => (
              <button
                key={c}
                onClick={() => setClient(c)}
                role="tab"
                aria-selected={client === c}
                className={`label rounded-md px-3 py-1.5 ${client === c ? "bg-white !text-zinc-900 shadow-sm" : "hover:!text-zinc-900"}`}
              >
                {c === "claude" ? "Claude Code" : "Other MCP clients"}
              </button>
            ))}
          </div>
          {client === "claude" ? (
            <div className="mt-3 flex items-start gap-3">
              <pre className="tnum flex-1 overflow-x-auto rounded-lg bg-zinc-100/70 p-3 text-[12.5px]">{command}</pre>
              <Copy text={command} what="command" />
            </div>
          ) : (
            <div className="mt-3 flex items-start gap-3">
              <pre className="tnum flex-1 overflow-x-auto rounded-lg bg-zinc-100/70 p-3 text-[12.5px]">{config}</pre>
              <Copy text={config} what="config" />
            </div>
          )}
        </div>
      </li>

      <li className="grid gap-3 sm:grid-cols-[48px_1fr]">
        <span className="tnum text-zinc-400">02</span>
        <div>
          <p className="font-semibold">Ask it</p>
          <div className="mt-3 flex items-start gap-3">
            <pre className="flex-1 rounded-lg bg-zinc-100/70 p-3 text-[13px]">{ask}</pre>
            <Copy text={ask} what="ask" />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            It asks for a name and your prices, creates your signing key on your machine, and prepares
            the rest.
          </p>
        </div>
      </li>

      <li className="grid gap-3 sm:grid-cols-[48px_1fr]">
        <span className="tnum text-zinc-400">03</span>
        <div>
          <p className="font-semibold">Sign the link it gives you</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            One message in your Concordium wallet. It is free and sends no transaction. About fifteen seconds later
            your agent is on-chain, in your name, and on the market. Your assistant then wires the
            emitter into your bot and sends a first test signal.
          </p>
        </div>
      </li>
    </ol>
  );
}
