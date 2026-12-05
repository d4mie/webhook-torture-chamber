import type { HandlerHealth } from "../lib/health";
import { CopyChip } from "./CopyChip";
import { IconFlask, IconPlugOff } from "./Icons";

export function OfflineBanner({ health }: { health: HandlerHealth }) {
  const down = [!health.naive ? "naive :4010" : null, !health.reference ? "reference :4020" : null].filter(Boolean);
  return (
    <section className="offline banner banner-warn reveal" aria-labelledby="offline-title" style={{ "--d": "40ms" } as React.CSSProperties}>
      <span className="banner-icon" aria-hidden="true">
        <IconPlugOff size={18} />
      </span>
      <div className="banner-body">
        <h2 id="offline-title">
          {down.length === 2 ? "Both handlers are offline" : `The ${down[0]} handler is offline`}
        </h2>
        <p>
          Start Postgres first. <code className="mono">npm run torture</code> boots both handlers, runs every scenario and
          writes a report. <code className="mono">npm run handlers</code> just boots them so the Run button works.
        </p>
        <div className="chips">
          <CopyChip command="npm run torture" />
          <CopyChip command="npm run handlers" />
        </div>
      </div>
    </section>
  );
}

export function EmptyState() {
  return (
    <section className="empty m-solid reveal" aria-labelledby="empty-title" style={{ "--d": "80ms" } as React.CSSProperties}>
      <span className="empty-icon" aria-hidden="true">
        <IconFlask size={22} />
      </span>
      <h2 id="empty-title">No runs yet</h2>
      <p>The first torture run writes a report under <code className="mono">reports/</code> and it shows up here.</p>
      <CopyChip command="npm run torture" />
    </section>
  );
}
