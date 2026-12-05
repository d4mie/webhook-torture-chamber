import type { ReactNode } from "react";

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="/">
          <span className="mark">
            W<i>T</i>C
          </span>
          <small>Webhook Torture Chamber</small>
        </a>
        <nav className="nav">
          <a href="/contract">Verification contract</a>
          <a href="https://github.com/d4mie/webhook-torture-chamber">Source</a>
        </nav>
      </header>
      {children}
    </div>
  );
}
