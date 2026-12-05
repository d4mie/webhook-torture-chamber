import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ProviderName } from "@wtc/core";

import { IconFile } from "../../../components/Icons";
import { ReportView } from "../../../components/ReportView";
import { formatWhen } from "../../../lib/format";
import { readReport } from "../../../lib/reports";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Run ${id}` };
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ provider?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const report = await readReport(id);
  if (!report) notFound();

  return (
    <div className="page">
      <header className="page-head reveal">
        <div className="page-head-text">
          <p className="eyebrow">Report</p>
          <h1 className="report-title">
            Run <span className="mono copyable">{report.id}</span>
          </h1>
          <p className="lede">
            A shareable snapshot of one chamber run. Every scenario, every assertion, and the ledger each handler wrote.
          </p>
          <dl className="report-meta">
            <div>
              <dt>Created</dt>
              <dd className="mono">
                <time dateTime={report.createdAt}>{formatWhen(report.createdAt)}</time>
              </dd>
            </div>
            <div>
              <dt>Currency</dt>
              <dd className="mono">{report.currency}</dd>
            </div>
            <div>
              <dt>Raw</dt>
              <dd>
                <a className="mono" href={`/api/reports/${report.id}`}>
                  /api/reports/{report.id}
                </a>
              </dd>
            </div>
          </dl>
        </div>
        <a className="btn btn-ghost press" href={`/api/reports/${report.id}`}>
          <IconFile size={15} />
          <span>View JSON</span>
        </a>
      </header>
      <ReportView
        report={report}
        provider={query.provider}
        hrefFor={(provider: ProviderName) => `/reports/${report.id}?provider=${provider}`}
      />
    </div>
  );
}
