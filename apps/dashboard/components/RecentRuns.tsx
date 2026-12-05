"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { RunSummary } from "../lib/reports";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${hh}:${mm}`;
}

function verdict(run: RunSummary, handler: string): "pass" | "fail" | "none" {
  const counts = run.counts[handler];
  if (!counts) return "none";
  return counts.failed > 0 ? "fail" : "pass";
}

function spoken(value: "pass" | "fail" | "none"): string {
  return value === "pass" ? "all passed" : value === "fail" ? "failures" : "not run";
}

export function RecentRuns({ runs }: { runs: RunSummary[] }) {
  const pathname = usePathname();
  if (runs.length === 0) {
    return <p className="side-empty">No runs yet.</p>;
  }
  return (
    <ol className="runs">
      {runs.map((run) => {
        const naive = verdict(run, "naive");
        const reference = verdict(run, "reference");
        const href = `/reports/${run.id}`;
        return (
          <li key={run.id}>
            <Link href={href} className="run-item press" aria-current={pathname === href ? "page" : undefined}>
              <span className="run-dots" aria-hidden="true">
                <span className={`hdot ${naive}`} />
                <span className={`hdot ${reference}`} />
              </span>
              <span className="run-id mono">{run.id.replace(/^rpt_/, "")}</span>
              <span className="run-when mono">{shortWhen(run.createdAt)}</span>
              <span className="sr-only">
                , naive {spoken(naive)}, reference {spoken(reference)}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
