import type { Metadata } from "next";
import Link from "next/link";
import { MODE } from "@/lib/mode";
import "./globals.css";

export const metadata: Metadata = {
  title: "XSignals",
  description:
    "A signal market where sellers cannot rewrite their record, and cannot abandon it. Built on Concordium.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Les extensions de navigateur (ColorZilla, Grammarly...) injectent des
          attributs sur <body> avant l'hydratation. React les voit comme un
          ecart serveur/client. On ignore donc les attributs de CE noeud
          uniquement : les vrais ecarts dans l'application restent signales. */}
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <header className="sticky top-0 z-10 border-b border-black/10 bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-stretch divide-x divide-black/10 border-x border-black/10">
            <Link
              href="/"
              className="flex items-center px-4 py-3.5 transition-colors hover:bg-black/5 sm:px-6"
            >
              <span className="text-base font-bold tracking-tight">XSignals</span>
            </Link>

            <nav className="flex flex-1 items-center gap-6 overflow-x-auto px-4 sm:px-6">
              <Link href="/market" className="label whitespace-nowrap transition-colors hover:!text-zinc-900">
                Market
              </Link>
              <Link href="/#how" className="label whitespace-nowrap transition-colors hover:!text-zinc-900">
                How it works
              </Link>
              <Link href="/#seal" className="label whitespace-nowrap transition-colors hover:!text-zinc-900">
                The seal
              </Link>
            </nav>

            <div className="hidden items-center px-6 md:flex">
              {/* Annoncer "Concordium testnet" pendant que le registre sort d'un
                  fichier local laisserait croire a une connexion qui n'existe
                  pas encore. On dit ce qui est vrai. */}
              <span className={`label ${MODE === "mock" ? "!text-no-600" : ""}`}>
                {MODE === "mock" ? "simulated registry" : "Concordium testnet"}
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>

        <footer className="border-t border-black/10">
          <div className="mx-auto max-w-6xl px-4 py-6">
            <p className="text-xs text-zinc-500">
              Built for the Concordium Trusted Agents Hackathon with Encode Club.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
