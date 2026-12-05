import { RunButton } from "../components/RunButton";
import { ReportView } from "../components/ReportView";
import { handlerHealth } from "../lib/health";
import { latestReport } from "../lib/reports";
import type { ProviderName } from "@wtc/core";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ provider?: string }>;
}) {
  const params = await searchParams;
  const [report, health] = await Promise.all([latestReport(), handlerHealth()]);
  const ready = health.naive && health.reference;

  return (
    <main>
      <section className="hero rise">
        <p className="kicker">Chamber</p>
        <h1>Chaos-test the webhook before it double-credits a customer.</h1>
        <p className="lede">
          Point the chamber at a handler. It signs Paystack, Stripe, and Flutterwave events locally, fires duplicates,
          replays, bad signatures, and out-of-order refunds, then reads the handler&apos;s ledger back.
        </p>
      </section>
      <div className="toolbar">
        <div className="dots" aria-label="Handler status">
          <span className={health.naive ? "dot on" : "dot"}>naive :4010</span>
          <span className={health.reference ? "dot on" : "dot"}>reference :4020</span>
        </div>
        <RunButton disabled={!ready} />
      </div>
      {!ready ? (
        <p className="lede">Start Postgres, then run <code>npm run torture</code>. That boots both handlers and writes a report.</p>
      ) : null}
      {report ? (
        <ReportView report={report} provider={params.provider} hrefFor={(provider: ProviderName) => `/?provider=${provider}`} />
      ) : (
        <div className="empty glass">No report yet. The first torture run writes one under <code>reports/</code>.</div>
      )}
    </main>
  );
}
