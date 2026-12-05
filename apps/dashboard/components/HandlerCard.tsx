import { CHARGE_AMOUNT_MINOR, formatNaira } from "@wtc/core";
import type { Counts, Exhibit, LedgerLine } from "@wtc/core";

import { percent } from "../lib/format";

const RING_R = 30;
const RING_C = 2 * Math.PI * RING_R;

/** Pass-rate ring: pass, fail and skip arcs drawn in order around one circle. */
function PassRing({ counts }: { counts: Counts }) {
  const total = counts.passed + counts.failed + counts.skipped;
  const ran = counts.passed + counts.failed;
  const rate = percent(counts.passed, ran);
  const segments = [
    { key: "pass", value: counts.passed },
    { key: "fail", value: counts.failed },
    { key: "skip", value: counts.skipped },
  ];
  let offset = 0;
  return (
    <figure className="ring" aria-label={`Pass rate ${rate}%: ${counts.passed} of ${ran} scenarios that ran`}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle cx="40" cy="40" r={RING_R} className="ring-track" />
        {total > 0
          ? segments.map((segment) => {
              const length = (segment.value / total) * RING_C;
              const gap = segment.value > 0 && segment.value < total ? 1.5 : 0;
              const node = (
                <circle
                  key={segment.key}
                  cx="40"
                  cy="40"
                  r={RING_R}
                  className={`ring-seg ${segment.key}`}
                  strokeDasharray={`${Math.max(length - gap, 0)} ${RING_C}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += length;
              return segment.value > 0 ? node : null;
            })
          : null}
      </svg>
      <figcaption>
        <strong className="num">{rate}%</strong>
        <span>pass rate</span>
      </figcaption>
    </figure>
  );
}

function StackedBar({ counts }: { counts: Counts }) {
  const total = Math.max(counts.passed + counts.failed + counts.skipped, 1);
  const parts = [
    { key: "pass", label: "passed", value: counts.passed },
    { key: "fail", label: "failed", value: counts.failed },
    { key: "skip", label: "skipped", value: counts.skipped },
  ];
  return (
    <div className="stack">
      <div className="stack-bar" aria-hidden="true">
        {parts.map((part) =>
          part.value > 0 ? (
            <span key={part.key} className={`stack-seg ${part.key}`} style={{ flexGrow: part.value / total }} />
          ) : null,
        )}
      </div>
      <dl className="stack-legend">
        {parts.map((part) => (
          <div key={part.key}>
            <dt>
              <span className={`swatch ${part.key}`} aria-hidden="true" />
              {part.label}
            </dt>
            <dd className="num">{part.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function prettyAccount(account: string): string {
  return account.replace(/_/g, " ");
}

/** The ledger exhibit as a T-account: debits on the left of the rule, credits on the right. */
function TAccount({ exhibit }: { exhibit: Exhibit }) {
  const debits = exhibit.ledger.filter((line) => line.direction === "debit");
  const credits = exhibit.ledger.filter((line) => line.direction === "credit");
  const rows = Math.max(debits.length, credits.length, 1);
  const sum = (lines: LedgerLine[]) => lines.reduce((total, line) => total + line.amountMinor, 0);
  const cell = (line: LedgerLine | undefined, side: "debit" | "credit") =>
    line ? (
      <>
        <span className="t-account-name mono">{prettyAccount(line.account)}</span>
        <span className="t-amount mono num">{formatNaira(line.amountMinor)}</span>
      </>
    ) : (
      <span className="t-none">{side === "debit" && debits.length === 0 ? "no debit posted" : ""}</span>
    );
  return (
    <table className="t-account">
      <caption className="sr-only">
        Ledger lines for {exhibit.reference}, {debits.length} debit and {credits.length} credit
      </caption>
      <thead>
        <tr>
          <th scope="col">
            Debit <span className="t-dr">Dr</span>
          </th>
          <th scope="col">
            Credit <span className="t-dr">Cr</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, index) => (
          <tr key={index}>
            <td>{cell(debits[index], "debit")}</td>
            <td>{cell(credits[index], "credit")}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>
            <span className="t-account-name">Total</span>
            <span className="t-amount mono num">{formatNaira(sum(debits))}</span>
          </td>
          <td>
            <span className="t-account-name">Total</span>
            <span className="t-amount mono num">{formatNaira(sum(credits))}</span>
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function BalanceBars({ exhibit }: { exhibit: Exhibit }) {
  const expected = CHARGE_AMOUNT_MINOR;
  const actual = exhibit.balanceMinor;
  const max = Math.max(expected, actual, 1);
  const ok = actual === expected;
  const rows = [
    { key: "expected", label: "Expected", value: expected, tone: "expected" },
    { key: "actual", label: "Actual", value: actual, tone: ok ? "pos" : "neg" },
  ];
  return (
    <div className="balance">
      <p className="balance-title">
        Merchant balance{" "}
        <span className={ok ? "balance-delta pos" : "balance-delta neg"}>
          {ok ? "matches" : `${actual > expected ? "+" : ""}${formatNaira(actual - expected)}`}
        </span>
      </p>
      <dl className="balance-bars">
        {rows.map((row) => (
          <div key={row.key} className="balance-row">
            <dt>{row.label}</dt>
            <dd>
              <span className="balance-track" aria-hidden="true">
                <span
                  className={`balance-fill ${row.tone}`}
                  style={{ width: `${Math.max((Math.max(row.value, 0) / max) * 100, row.value > 0 ? 2 : 0)}%` }}
                />
              </span>
              <span className="mono num balance-value">{formatNaira(row.value)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function HandlerCard({
  title,
  port,
  counts,
  exhibit,
  delay,
}: {
  title: string;
  port: string;
  counts: Counts;
  exhibit: Exhibit | undefined;
  delay: number;
}) {
  const tone = counts.failed > 0 ? "fail" : "pass";
  const balanced = exhibit ? exhibit.ledgerSumMinor === 0 : null;
  return (
    <article className={`handler-card m-solid lift reveal ${tone}`} style={{ "--d": `${delay}ms` } as React.CSSProperties}>
      <header className="handler-head">
        <div>
          <h3>{title}</h3>
          <p className="mono handler-target">localhost{port}</p>
        </div>
        <span className={`pill ${tone === "fail" ? "pill-neg" : "pill-pos"}`}>
          {tone === "fail" ? `${counts.failed} failing` : "all passing"}
        </span>
      </header>

      <div className="handler-score">
        <PassRing counts={counts} />
        <StackedBar counts={counts} />
      </div>

      <section className="exhibit" aria-label={`${title} ledger exhibit`}>
        <div className="exhibit-head">
          <div>
            <p className="eyebrow">Ledger exhibit</p>
            <p className="exhibit-sub">
              {exhibit
                ? `One ₦5,000 ${exhibit.provider} charge, delivered ${exhibit.deliveries}×`
                : "No exhibit on this report."}
            </p>
          </div>
          {balanced === null ? null : (
            <span className={`stamp ${balanced ? "pos" : "neg"}`}>
              {balanced ? "Balanced" : "Unbalanced"}
            </span>
          )}
        </div>
        {exhibit ? (
          <>
            <TAccount exhibit={exhibit} />
            <p className="exhibit-sum">
              Signed sum <span className={`mono num ${balanced ? "pos" : "neg"}`}>{formatNaira(exhibit.ledgerSumMinor)}</span>
              <span className="exhibit-sum-note">debits − credits, must be ₦0.00</span>
            </p>
            <BalanceBars exhibit={exhibit} />
          </>
        ) : null}
      </section>
    </article>
  );
}
