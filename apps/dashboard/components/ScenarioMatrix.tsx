import { PROVIDERS } from "@wtc/core";
import type { ProviderName, Report } from "@wtc/core";

import { IconCheck, IconCross, IconDash } from "./Icons";
import { HANDLER_ORDER, PROVIDER_LABEL, scenarioIndex, scenariosFor, verdictOf } from "./scenarioData";
import type { Verdict } from "./scenarioData";

const WORD: Record<Verdict, string> = { pass: "pass", fail: "fail", skip: "skip", unverified: "unverified", none: "not run" };

function Glyph({ verdict }: { verdict: Verdict }) {
  if (verdict === "pass") return <IconCheck size={12} strokeWidth={3} />;
  if (verdict === "fail") return <IconCross size={12} strokeWidth={3} />;
  return <IconDash size={12} strokeWidth={3} />;
}

/** Hero visual: every scenario × (handler, provider) as one coloured square. */
export function ScenarioMatrix({
  report,
  hrefFor,
}: {
  report: Report;
  hrefFor: (provider: ProviderName) => string;
}) {
  const rows = scenarioIndex(report);
  const columns = HANDLER_ORDER.flatMap((handler) =>
    PROVIDERS.map((provider) => ({
      handler,
      provider,
      scenarios: scenariosFor(report, handler.key, provider),
    })),
  );

  return (
    <section className="matrix-card m-solid reveal" style={{ "--d": "160ms" } as React.CSSProperties} aria-labelledby="matrix-title">
      <header className="section-head">
        <div>
          <p className="eyebrow">Scenario matrix</p>
          <h2 id="matrix-title">
            {rows.length} scenarios × {columns.length} targets
          </h2>
        </div>
        <ul className="legend" aria-label="Legend">
          <li>
            <span className="cell pass" aria-hidden="true">
              <Glyph verdict="pass" />
            </span>
            Pass
          </li>
          <li>
            <span className="cell fail" aria-hidden="true">
              <Glyph verdict="fail" />
            </span>
            Fail
          </li>
          <li>
            <span className="cell skip" aria-hidden="true">
              <Glyph verdict="skip" />
            </span>
            Skip
          </li>
        </ul>
      </header>

      <div className="matrix-scroll" tabIndex={0} aria-label="Scenario matrix, scrolls horizontally" role="region">
        <table className="matrix">
          <caption className="sr-only">
            Pass, fail or skip for each scenario, per handler and provider. Select a square to open that scenario.
          </caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="matrix-corner">
                Scenario
              </th>
              {HANDLER_ORDER.map((handler) => (
                <th key={handler.key} scope="colgroup" colSpan={PROVIDERS.length} className={`matrix-group ${handler.key}`}>
                  <span>{handler.label}</span> <span className="mono matrix-port">{handler.port}</span>
                </th>
              ))}
            </tr>
            <tr>
              {columns.map((column, index) => (
                <th
                  key={`${column.handler.key}-${column.provider}`}
                  scope="col"
                  className={index % PROVIDERS.length === 0 ? "matrix-provider group-start" : "matrix-provider"}
                >
                  <span className="sr-only">{column.handler.label} </span>
                  {PROVIDER_LABEL[column.provider]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="matrix-title">
                  {row.title}
                </th>
                {columns.map((column, index) => {
                  const scenario = column.scenarios.find((item) => item.id === row.id);
                  const verdict = verdictOf(scenario);
                  const label = `${row.title}: ${column.handler.label} on ${PROVIDER_LABEL[column.provider]}, ${WORD[verdict]}`;
                  const visual = verdict === "unverified" ? "skip" : verdict;
                  const note = scenario?.detail ?? scenario?.unverifiedReason ?? scenario?.skipReason;
                  return (
                    <td key={`${column.handler.key}-${column.provider}`} className={index % PROVIDERS.length === 0 ? "group-start" : undefined}>
                      <a className={`cell ${visual}`} href={`${hrefFor(column.provider)}#sc-${row.id}`} title={note ? `${label}. ${note}` : label}>
                        <span aria-hidden="true">
                          <Glyph verdict={verdict} />
                        </span>
                        <span className="sr-only">{WORD[verdict]}</span>
                      </a>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="matrix-title matrix-total">
                Passed
              </th>
              {columns.map((column, index) => {
                const passed = column.scenarios.filter((item) => item.status === "passed" && !item.unverified).length;
                const failed = column.scenarios.filter((item) => item.status === "failed").length;
                const ran = passed + failed;
                const label = ran === 0 && column.scenarios.some((item) => item.unverified) ? "unverified" : `${passed}/${ran}`;
                return (
                  <td key={`${column.handler.key}-${column.provider}`} className={index % PROVIDERS.length === 0 ? "group-start" : undefined}>
                    <span className={`mono num matrix-count ${ran > 0 && passed === ran ? "pos" : failed > 0 ? "neg" : ""}`}>
                      {label}
                    </span>
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
