"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * La barre du haut : un materiau translucide au-dessus du contenu qui defile.
 * Son bord n'apparait que lorsque du contenu passe dessous, et la page courante
 * est marquee, pour qu'on sache toujours ou l'on est.
 */
const NAV: { href: string; label: string; match: (p: string) => boolean }[] = [
  { href: "/discover", label: "Discover", match: (p) => p.startsWith("/discover") || p.startsWith("/agents") },
  { href: "/build", label: "Build", match: (p) => p.startsWith("/build") || p.startsWith("/connect") },
  { href: "/#how", label: "How it works", match: () => false },
  { href: "/#seal", label: "The seal", match: () => false },
];

export default function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => el.setAttribute("data-scrolled", String(window.scrollY > 4));
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header ref={ref} className="chrome sticky top-0 z-10">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link href="/" className="press -ml-2 rounded-md px-2 py-3.5 text-base font-bold tracking-tight">
          XSignals
        </Link>

        <nav className="ml-2 flex flex-1 items-center gap-1 overflow-x-auto sm:ml-6">
          {NAV.map((n) => {
            const active = n.match(pathname);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`press label whitespace-nowrap rounded-md px-2.5 py-1.5 hover:!text-zinc-900 ${
                  active ? "bg-black/[0.06] !text-zinc-900" : ""
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>

        <span className="label hidden items-center gap-1.5 md:inline-flex">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-seal-500" aria-hidden />
          Concordium testnet
        </span>
      </div>
    </header>
  );
}
