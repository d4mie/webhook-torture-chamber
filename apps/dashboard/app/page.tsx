import Link from "next/link";
import type { ProviderName } from "@wtc/core";

import { ReportView } from "../components/ReportView";
import { RunButton } from "../components/RunButton";
import { EmptyState, OfflineBanner } from "../components/States";
import { formatWhen } from "../lib/format";
import { handlerHealth } from "../lib/health";
import { latestReport } from "../lib/reports";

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
    <div className="page">
      <header className="page-head reveal">
        <div className="page-head-text">
          <p className="eyebrow">Chamber · overview</p>
          <h1>Chaos-test the webhook before it double-credits a customer.</h1>
          <p className="lede">
            The chamber signs Paystack, Flutterwave, Monnify, Squad, OPay, and Stripe events locally, fires
            duplicates, replays, refunds, and bad signatures at a handler, then reads its ledger back. Moniepoint
            stays listed and unverified until a public signature scheme exists.
          </p>
          {report ? (
            <p className="run-meta">
              <span>Latest run</span>
              <Link className="mono run-meta-id" href={`/reports/${report.id}`}>
                {report.id}
              </Link>
              <span className="mono">{formatWhen(report.createdAt)}</span>
              <a href={`/api/reports/${report.id}`} className="run-meta-link">
                JSON
              </a>
            </p>
          ) : null}
        </div>
        <RunButton disabled={!ready} />
      </header>

      {!ready ? <OfflineBanner health={health} /> : null}

      {report ? (
        <ReportView report={report} provider={params.provider} hrefFor={(provider: ProviderName) => `/?provider=${provider}`} />
      ) : (
        <EmptyState />
      )}
    </div>
  );
}
