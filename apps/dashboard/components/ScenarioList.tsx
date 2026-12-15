import { PROVIDERS } from "@wtc/core";
import type { ProviderName, Report, ScenarioResult } from "@wtc/core";

import { IconCheck, IconChevron, IconCross } from "./Icons";
import { PROVIDER_LABEL, scenariosFor, verdictOf } from "./scenarioData";
import type { Verdict } from "./scenarioData";

const PILL: Record<Verdict, { className: string; text: string }> = {
  pass: { className: "pill pill-pos", text: "Pass" },
  fail: { className: "pill pill-neg", text: "Fail" },
  skip: { className: "pill pill-muted", text: "Skip" },
  unverified: { className: "pill pill-muted", text: "Unverified" },
  none: { className: "pill pill-muted", text: "n/a" },
};

function VerdictCell({ who, scenario }: { who: string; scenario: ScenarioResult | undefined }) {
  const verdict = verdictOf(scenario);
  const pill = PILL[verdict];
  const note = scenario?.detail ?? scenario?.unverifiedReason ?? scenario?.skipReason ?? scenario?.error;
  return (
    <div className="sc-verdict">
      <span className="sc-who">{who}</span>
      <span className={pill.className}>{pill.text}</span>
      {note ? <p className="sc-note">{note}</p> : null}
    </div>
  );
}

function Timeline({ who, scenario }: { who: string; scenario: ScenarioResult | undefined }) {
  const assertions = scenario?.assertions ?? [];
  const passed = assertions.filter((item) => item.passed).length;
  return (
    <div className="timeline-col">
      <p className="timeline-head">
        <span>{who}</span>
        <span className="mono num">
          {passed}/{assertions.length}
        </span>
        {scenario ? <span className="mono timeline-ms">{scenario.durationMs} ms</span> : null}
      </p>
      {assertions.length === 0 ? (
        <p className="timeline-empty">{scenario?.skipReason ?? "No assertions recorded."}</p>
      ) : (
        <ol className="timeline">
          {assertions.map((assertion, index) => (
            <li key={`${assertion.name}-${index}`} className={assertion.passed ? "ok" : "bad"}>
              <span className="node" aria-hidden="true">
                {assertion.passed ? <IconCheck size={11} strokeWidth={3} /> : <IconCross size={11} strokeWidth={3} />}
              </span>
              <span className="sr-only">{assertion.passed ? "Passed: " : "Failed: "}</span>
              <span className="tl-name">{assertion.name}</span>
              <span className="tl-values">
                <span className="tl-k">expected</span>
                <code className="mono">{assertion.expected}</code>
                <span className="tl-k">actual</span>
                <code className={`mono ${assertion.passed ? "" : "neg"}`}>{assertion.actual}</code>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function tabDot(scenarios: ScenarioResult[]): "pass" | "fail" | "none" {
  if (scenarios.length === 0) return "none";
  if (scenarios.some((item) => item.status === "failed")) return "fail";
  if (scenarios.some((item) => item.status === "passed" && !item.unverified)) return "pass";
  return "none";
}

export function ScenarioList({
  report,
  selected,
  hrefFor,
}: {
  report: Report;
  selected: ProviderName;
  hrefFor: (provider: ProviderName) => string;
}) {
  const naive = scenariosFor(report, "naive", selected);
  const reference = scenariosFor(report, "reference", selected);
  const rows = reference.length > 0 ? reference : naive;

  return (
    <section className="scenarios reveal" style={{ "--d": "240ms" } as React.CSSProperties} aria-labelledby="scenarios-title">
      <header className="section-head">
        <div>
          <p className="eyebrow">Scenarios by provider</p>
          <h2 id="scenarios-title">{PROVIDER_LABEL[selected]} scenarios</h2>
        </div>
        <nav className="segmented" aria-label="Provider">
          {PROVIDERS.map((name) => {
            const dots = [tabDot(scenariosFor(report, "naive", name)), tabDot(scenariosFor(report, "reference", name))];
            return (
              <a key={name} href={hrefFor(name)} className="press" aria-current={name === selected ? "page" : undefined}>
                <span className="seg-dots" aria-hidden="true">
                  {dots.map((dot, index) => (
                    <span key={index} className={`hdot sm ${dot}`} />
                  ))}
                </span>
                {PROVIDER_LABEL[name]}
              </a>
            );
          })}
        </nav>
      </header>

      <div className="sc-table m-solid">
        <div className="sc-header" aria-hidden="true">
          <span>Scenario</span>
          <span>Naive</span>
          <span>Reference</span>
        </div>
        <ol className="sc-rows">
          {rows.map((row) => {
            const naiveRow = naive.find((item) => item.id === row.id);
            const referenceRow = reference.find((item) => item.id === row.id);
            const count = Math.max(naiveRow?.assertions.length ?? 0, referenceRow?.assertions.length ?? 0);
            return (
              <li key={row.id} id={`sc-${row.id}`} className="sc-row">
                <div className="sc-main">
                  <h3>{row.title}</h3>
                  <p>{row.summary}</p>
                </div>
                <VerdictCell who="Naive" scenario={naiveRow} />
                <VerdictCell who="Reference" scenario={referenceRow} />
                <details className="sc-details">
                  <summary className="press">
                    <IconChevron size={13} className="sc-chev" />
                    <span>
                      {count} assertion{count === 1 ? "" : "s"}
                    </span>
                    <span className="mono sc-id">{row.id}</span>
                  </summary>
                  <div className="timelines">
                    <Timeline who="Naive" scenario={naiveRow} />
                    <Timeline who="Reference" scenario={referenceRow} />
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
