"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { IconContract, IconExternal, IconGithub, IconOverview } from "./Icons";

const SOURCE = "https://github.com/d4mie/webhook-torture-chamber";

export function NavLinks() {
  const pathname = usePathname();
  const overview = pathname === "/";
  const contract = pathname.startsWith("/contract");
  return (
    <nav className="side-nav" aria-label="Site">
      <Link href="/" className="nav-item press" aria-current={overview ? "page" : undefined}>
        <IconOverview size={15} />
        <span>Overview</span>
      </Link>
      <Link href="/contract" className="nav-item press" aria-current={contract ? "page" : undefined}>
        <IconContract size={15} />
        <span>Contract</span>
      </Link>
      <a href={SOURCE} className="nav-item press" rel="noreferrer">
        <IconGithub size={15} />
        <span>
          Source<span className="nav-long"> on GitHub</span>
        </span>
        <IconExternal size={12} className="nav-ext" />
      </a>
    </nav>
  );
}
