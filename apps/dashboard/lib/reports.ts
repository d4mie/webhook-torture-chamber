import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Counts, Report } from "@wtc/core";

import { reportsDir } from "./paths";

const ID = /^rpt_[a-z0-9_]+$/i;

export interface RunSummary {
  id: string;
  createdAt: string;
  /** Pass/fail/skip counts keyed by handler name (naive, reference). */
  counts: Record<string, Counts>;
}

export async function readReport(id: string): Promise<Report | null> {
  if (!ID.test(id)) return null;
  try {
    const raw = await readFile(path.join(reportsDir(), `${id}.json`), "utf8");
    return JSON.parse(raw) as Report;
  } catch {
    return null;
  }
}

/** Every readable report, newest first. */
async function allReports(): Promise<Report[]> {
  let names: string[];
  try {
    names = await readdir(reportsDir());
  } catch {
    return [];
  }
  const reports: Report[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const id = name.slice(0, -".json".length);
    const report = await readReport(id);
    if (report) reports.push(report);
  }
  reports.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return reports;
}

export async function latestReport(): Promise<Report | null> {
  const reports = await allReports();
  return reports[0] ?? null;
}

export async function listReports(): Promise<RunSummary[]> {
  const reports = await allReports();
  return reports.map((report) => ({ id: report.id, createdAt: report.createdAt, counts: report.summary }));
}
