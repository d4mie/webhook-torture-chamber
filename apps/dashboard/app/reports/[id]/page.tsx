import { notFound } from "next/navigation";

import { ReportView } from "../../../components/ReportView";
import { readReport } from "../../../lib/reports";
import type { ProviderName } from "@wtc/core";

export const dynamic = "force-dynamic";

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
    <main>
      <section className="hero rise">
        <p className="kicker">Report</p>
        <h1>Run {report.id}</h1>
        <p className="lede">
          Shareable result from {report.createdAt}. The JSON for this page is{" "}
          <a href={`/api/reports/${report.id}`}>/api/reports/{report.id}</a>.
        </p>
      </section>
      <ReportView
        report={report}
        provider={query.provider}
        hrefFor={(provider: ProviderName) => `/reports/${report.id}?provider=${provider}`}
      />
    </main>
  );
}
