import type { ReactNode } from "react";

import { ThemeToggle } from "./ThemeToggle";

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="wash" aria-hidden="true" />
      <div className="letterbox" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
      <div className="shell">
        <header className="top glass glass-strong">
          <a className="brand" href="/">
            <span className="mark">
              W<i>T</i>C
            </span>
            <small>Chamber</small>
          </a>
          <nav className="nav" aria-label="Site">
            <a href="/contract">Contract</a>
            <a href="https://github.com/d4mie/webhook-torture-chamber">Source</a>
            <ThemeToggle />
          </nav>
        </header>
        {children}
      </div>
    </>
  );
}
