import type { Metadata, Viewport } from "next";
import SiteHeader from "@/components/SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "XSignals",
  description:
    "A signal market where builders cannot rewrite their record, and cannot abandon it. Built on Concordium.",
};

/** La barre du navigateur mobile prend la couleur du fond : un seul plan. */
export const viewport: Viewport = { themeColor: "#fafafa" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Les extensions de navigateur (ColorZilla, Grammarly...) injectent des
          attributs sur <body> avant l'hydratation. React les voit comme un
          ecart serveur/client. On ignore donc les attributs de CE noeud
          uniquement : les vrais ecarts dans l'application restent signales. */}
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <SiteHeader />

        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>

        <footer className="border-t border-black/10">
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
            <p className="text-xs text-zinc-500">
              Built for the Concordium Trusted Agents Hackathon with Encode Club.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
