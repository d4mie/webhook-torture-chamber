import { countScenarios, formatNaira, PROVIDERS } from "@wtc/core";
import type { Exhibit, ProviderName, Report, ScenarioResult } from "@wtc/core";

function isProvider(value: string | undefined): value is ProviderName {
  return !!value && (PROVIDERS as readonly string[]).includes(value);
}

function scenariosFor(report: Report, handler: string, provider: ProviderName): ScenarioResult[] {
  return (
    report.handlers.find((item) => item.handler === handler)?.providers.find((item) => item.provider === provider)
      ?.scenarios ?? []
  );
}

function Ledger({ exhibit }: { exhibit: Exhibit | undefined }) {
  if (!exhibit) return <p className="why">No exhibit on this report.</p>;
  const balanced = exhibit.ledgerSumMinor === 0;
  return (
    <>
      <div className="figures">
        <div>
          <p>Merchant balance</p>
          <strong className={exhibit.balanceMinor === 500_000 ? "good" : "bad"}>{formatNaira(exhibit.balanceMinor)}</strong>
        </div>
        <div>
          <p>Ledger signed sum</p>
          <strong className={balanced ? "good" : "bad"}>{formatNaira(exhibit.ledgerSumMinor)}</strong>
          {balanced ? <span className="stamp">BALANCED</span> : <span className="stamp bad">UNBALANCED</span>}
        </div>
      </div>
      <table className="ledger">
        <thead>
          <tr>
            <th>Account</th>
            <th>Direction</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {exhibit.ledger.map((line) => (
            <tr key={line.id}>
              <td>{line.account}</td>
              <td>{line.direction}</td>
              <td className="num">{formatNaira(line.amountMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Pill({ scenario }: { scenario: ScenarioResult | undefined }) {
  if (!scenario) return <span className="pill skipped">n/a</span>;
  return (
    <>
      <span className={`pill ${scenario.status}`}>{scenario.status === "passed" ? "PASS" : scenario.status === "failed" ? "FAIL" : "SKIP"}</span>
      {scenario.detail ? <span className="why">{scenario.detail}</span> : null}
      {scenario.skipReason ? <span className="why">{scenario.skipReason}</span> : null}
    </>
  );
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
  const naive = scenariosFor(report, "naive", selected);
  const reference = scenariosFor(report, "reference", selected);
  const naiveCounts = countScenarios(naive);
  const referenceCounts = countScenarios(reference);
  const rows = reference.length > 0 ? reference : naive;

  return (
    <>
      <div className="toolbar">
        <nav className="tabs" aria-label="Provider">
          {PROVIDERS.map((name) => (
            <a key={name} href={hrefFor(name)} aria-current={name === selected ? "page" : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <p className="share">
          <span>{report.id}</span>
          <a href={`/api/reports/${report.id}`}>JSON</a>
          <a href={`/reports/${report.id}?provider=${selected}`}>Report page</a>
        </p>
      </div>

      <section className="board" aria-label="Handler scores">
        <article className={`card glass sheen ${naiveCounts.failed > 0 ? "fail" : "pass"}`}>
          <header>
            <h2>Naive handler</h2>
            <span className="score">
              {naiveCounts.passed} passed · {naiveCounts.failed} failed
            </span>
          </header>
          <Ledger exhibit={report.exhibit.naive} />
        </article>
        <article className={`card glass sheen ${referenceCounts.failed > 0 ? "fail" : "pass"}`}>
          <header>
            <h2>Reference handler</h2>
            <span className="score">
              {referenceCounts.passed} passed · {referenceCounts.failed} failed
              {referenceCounts.skipped ? ` · ${referenceCounts.skipped} skipped` : ""}
            </span>
          </header>
          <Ledger exhibit={report.exhibit.reference} />
        </article>
      </section>

      <div className="section-label">
        <h2>{selected} scenarios</h2>
        <p>A duplicate ₦5,000 Paystack charge is the ledger exhibit above, separate from the scenario rows.</p>
      </div>

      <div className="panel glass">
      <table className="grid">
        <thead>
          <tr>
            <th>Scenario</th>
            <th>Naive</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const naiveRow = naive.find((item) => item.id === row.id);
            const referenceRow = reference.find((item) => item.id === row.id);
            return (
              <tr key={row.id}>
                <td className="title">
                  {row.title}
                  <small>{row.summary}</small>
                </td>
                <td className="verdict">
                  <span className="who">Naive</span>
                  <Pill scenario={naiveRow} />
                </td>
                <td className="verdict">
                  <span className="who">Reference</span>
                  <Pill scenario={referenceRow} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
