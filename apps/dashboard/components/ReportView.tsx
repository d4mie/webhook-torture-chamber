import { addCounts, countScenarios } from "@wtc/core";
import type { Counts, ProviderName, Report } from "@wtc/core";

import { HandlerCard } from "./HandlerCard";
import { ScenarioList } from "./ScenarioList";
import { ScenarioMatrix } from "./ScenarioMatrix";
import { HANDLER_ORDER, isProvider } from "./scenarioData";

function countsFor(report: Report, handler: string): Counts {
  const summary = report.summary[handler];
  if (summary) return summary;
  const run = report.handlers.find((item) => item.handler === handler);
  return addCounts((run?.providers ?? []).map((provider) => countScenarios(provider.scenarios)));
}

export function ReportView({
  report,
  provider,
  hrefFor,
}: {
  report: Report;
  provider: string | undefined;
  hrefFor: (provider: ProviderName) => string;
}) {
  const selected = isProvider(provider) ? provider : "paystack";

  return (
    <>
      <section className="scoreboard" aria-labelledby="scoreboard-title">
        <h2 id="scoreboard-title" className="sr-only">
          Handler scoreboard
        </h2>
        {HANDLER_ORDER.map((handler, index) => (
          <HandlerCard
            key={handler.key}
            title={`${handler.label} handler`}
            port={handler.port}
            counts={countsFor(report, handler.key)}
            exhibit={report.exhibit[handler.key]}
            delay={60 + index * 60}
          />
        ))}
      </section>
      <ScenarioMatrix report={report} hrefFor={hrefFor} />
      <ScenarioList report={report} selected={selected} hrefFor={hrefFor} />
    </>
  );
}
