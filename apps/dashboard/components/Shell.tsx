import Link from "next/link";
import type { ReactNode } from "react";

import type { HandlerHealth } from "../lib/health";
import type { RunSummary } from "../lib/reports";
import { BrandMark } from "./BrandMark";
import { NavLinks } from "./NavLinks";
import { RecentRuns } from "./RecentRuns";
import { ThemeToggle } from "./ThemeToggle";

const HANDLERS: { key: keyof HandlerHealth; name: string; port: string }[] = [
  { key: "naive", name: "naive", port: ":4010" },
  { key: "reference", name: "reference", port: ":4020" },
];

export function Shell({
  children,
  health,
  runs,
}: {
  children: ReactNode;
  health: HandlerHealth;
  runs: RunSummary[];
}) {
  const up = HANDLERS.filter((handler) => health[handler.key]).length;
  return (
    <>
      <div className="backdrop" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="app">
        <aside className="side m-glass">
          <Link href="/" className="brand press" aria-label="Webhook Torture Chamber, overview">
            <BrandMark size={28} />
            <span className="brand-text">
              <strong>Torture Chamber</strong>
              <small className="mono">webhooks · NGN</small>
            </span>
          </Link>

          <div className="side-status" aria-label={`${up} of 2 handlers up`} role="group">
            {HANDLERS.map((handler) => (
              <span key={handler.key} className="mini-status mono" title={`${handler.name} ${handler.port} ${health[handler.key] ? "up" : "down"}`}>
                <span className={health[handler.key] ? "live-dot" : "live-dot off"} aria-hidden="true" />
                {handler.port}
              </span>
            ))}
          </div>

          <NavLinks />

          <section className="side-section side-handlers" aria-labelledby="side-handlers">
            <h2 id="side-handlers" className="eyebrow">
              Handlers
            </h2>
            <ul>
              {HANDLERS.map((handler) => (
                <li key={handler.key} className="handler-row">
                  <span className={health[handler.key] ? "live-dot" : "live-dot off"} aria-hidden="true" />
                  <span className="handler-name">{handler.name}</span>
                  <span className="mono handler-port">{handler.port}</span>
                  <span className={`handler-state ${health[handler.key] ? "up" : "down"}`}>
                    {health[handler.key] ? "up" : "down"}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="side-section side-runs" aria-labelledby="side-runs">
            <h2 id="side-runs" className="eyebrow">
              Recent runs
            </h2>
            <RecentRuns runs={runs.slice(0, 10)} />
          </section>

          <div className="side-foot">
            <span className="side-foot-label">Theme</span>
            <ThemeToggle />
          </div>
        </aside>
        <main id="main" className="main">
          {children}
        </main>
      </div>
    </>
  );
}
