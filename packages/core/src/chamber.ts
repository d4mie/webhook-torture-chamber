import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { createHandlerClient } from "./http.js";
import { runSuite } from "./runner.js";
import { adminToken, loadSecrets } from "./secrets.js";
import type { ChamberSecrets, Counts, Exhibit, HandlerRun, ProviderName, Report, ScenarioResult } from "./types.js";
import { CHARGE_AMOUNT_MINOR, DEFAULTS, PROVIDERS } from "./types.js";

export function countScenarios(scenarios: ScenarioResult[]): Counts {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const scenario of scenarios) {
    if (scenario.status === "failed") failed += 1;
    else if (scenario.status === "skipped" || scenario.unverified) skipped += 1;
    else passed += 1;
  }
  return { passed, failed, skipped };
}

export function addCounts(counts: Counts[]): Counts {
  return counts.reduce(
    (total, count) => ({
      passed: total.passed + count.passed,
      failed: total.failed + count.failed,
      skipped: total.skipped + count.skipped,
    }),
    { passed: 0, failed: 0, skipped: 0 },
  );
}

export async function runExhibit(options: {
  handler: string;
  target: string;
  secrets: ChamberSecrets;
  adminToken: string;
}): Promise<Exhibit> {
  const client = createHandlerClient(options);
  const reference = "ref_exhibit";
  await client.reset();
  await client.initTransaction({ reference, amountMinor: CHARGE_AMOUNT_MINOR, provider: "paystack" });
  const nowSec = Math.floor(Date.now() / 1000);
  const event = {
    provider: "paystack" as const,
    kind: "charge.success" as const,
    providerObjectId: "9001",
    reference,
    amountMinor: CHARGE_AMOUNT_MINOR,
    occurredAt: nowSec,
    signedAt: nowSec,
    signature: "valid" as const,
  };
  await client.deliver(event);
  await client.deliver(event);
  const snapshot = await client.verify();
  return {
    handler: options.handler,
    provider: "paystack",
    reference,
    balanceMinor: snapshot.balanceMinor,
    ledgerSumMinor: snapshot.ledgerSumMinor,
    ledger: snapshot.ledger,
    deliveries: 2,
  };
}

export async function runChamber(options?: {
  handlers?: { handler: string; target: string }[];
  providers?: ProviderName[];
  secrets?: ChamberSecrets;
  adminToken?: string;
  reportsDir?: string;
}): Promise<Report> {
  const secrets = options?.secrets ?? loadSecrets();
  const token = options?.adminToken ?? adminToken();
  const providers = options?.providers ?? [...PROVIDERS];
  const handlers = options?.handlers ?? [
    { handler: "naive", target: process.env.NAIVE_URL || DEFAULTS.naiveUrl },
    { handler: "reference", target: process.env.REFERENCE_URL || DEFAULTS.referenceUrl },
  ];

  const handlerRuns: HandlerRun[] = [];
  for (const handler of handlers) {
    const providerRuns = [];
    for (const provider of providers) {
      providerRuns.push(
        await runSuite({
          target: handler.target,
          provider,
          secrets,
          adminToken: token,
        }),
      );
    }
    handlerRuns.push({ handler: handler.handler, target: handler.target, providers: providerRuns });
  }

  const exhibit: Record<string, Exhibit> = {};
  for (const handler of handlers) {
    exhibit[handler.handler] = await runExhibit({
      handler: handler.handler,
      target: handler.target,
      secrets,
      adminToken: token,
    });
  }

  const summary: Record<string, Counts> = {};
  for (const handler of handlerRuns) {
    summary[handler.handler] = addCounts(handler.providers.map((provider) => countScenarios(provider.scenarios)));
  }

  const report: Report = {
    id: `rpt_${randomBytes(4).toString("hex")}`,
    createdAt: new Date().toISOString(),
    currency: "NGN",
    exhibit,
    handlers: handlerRuns,
    summary,
  };

  if (options?.reportsDir) {
    await mkdir(options.reportsDir, { recursive: true });
    await writeFile(path.join(options.reportsDir, `${report.id}.json`), `${JSON.stringify(report, null, 2)}\n`);
  }

  return report;
}

const NAIVE_MUST_FAIL = [
  "exact-duplicate",
  "delayed-replay",
  "out-of-order",
  "concurrent-duplicates",
  "invalid-signature",
  "missing-signature",
  "stale-timestamp",
  "slow-then-retry",
  "error-then-retry",
  "amount-mismatch",
  "unknown-event",
  "malformed-body",
  "refund-after-success",
  "transfer-reversed",
  "kobo-naira-confusion",
  "late-signed-webhook",
] as const;

/** The chamber is only "done" when the reference handler is clean and the naive one is visibly not. */
export function assessChamber(report: Report): string[] {
  const problems: string[] = [];
  const reference = report.handlers.find((handler) => handler.handler === "reference");
  const naive = report.handlers.find((handler) => handler.handler === "naive");
  if (!reference) problems.push("missing reference handler run");
  if (!naive) problems.push("missing naive handler run");

  for (const provider of reference?.providers ?? []) {
    for (const scenario of provider.scenarios) {
      if (scenario.status === "failed") {
        problems.push(`reference ${provider.provider} ${scenario.id} failed${scenario.detail ? ` (${scenario.detail})` : ""}`);
      }
    }
  }

  const paystack = naive?.providers.find((provider) => provider.provider === "paystack");
  for (const id of NAIVE_MUST_FAIL) {
    const scenario = paystack?.scenarios.find((item) => item.id === id);
    if (!scenario || scenario.status !== "failed") {
      problems.push(`naive paystack ${id} should fail, got ${scenario?.status ?? "missing"}`);
    }
  }

  const referenceExhibit = report.exhibit.reference;
  const naiveExhibit = report.exhibit.naive;
  if (!referenceExhibit || referenceExhibit.ledgerSumMinor !== 0 || referenceExhibit.balanceMinor !== CHARGE_AMOUNT_MINOR) {
    problems.push(
      `reference exhibit should be balance ${CHARGE_AMOUNT_MINOR} and ledger sum 0, got balance ${referenceExhibit?.balanceMinor} sum ${referenceExhibit?.ledgerSumMinor}`,
    );
  }
  if (!naiveExhibit || naiveExhibit.balanceMinor !== CHARGE_AMOUNT_MINOR * 2 || naiveExhibit.ledgerSumMinor === 0) {
    problems.push(
      `naive exhibit should double-credit and not balance, got balance ${naiveExhibit?.balanceMinor} sum ${naiveExhibit?.ledgerSumMinor}`,
    );
  }

  return problems;
}

export function formatReport(report: Report): string {
  const lines: string[] = ["Webhook Torture Chamber", ""];
  for (const handler of report.handlers) {
    for (const provider of handler.providers) {
      for (const warning of provider.warnings) {
        lines.push(`${handler.handler.padEnd(10)} ${provider.provider.padEnd(12)} UNVERIFIED  ${warning}`);
      }
      for (const scenario of provider.scenarios) {
        const mark = scenario.status === "failed" ? "FAIL" : scenario.status === "skipped" ? "SKIP" : scenario.unverified ? "UNVERIFIED" : "PASS";
        const extra = scenario.detail ?? scenario.unverifiedReason ?? scenario.skipReason ?? "";
        lines.push(
          `${handler.handler.padEnd(10)} ${provider.provider.padEnd(12)} ${scenario.id.padEnd(24)} ${mark.padEnd(10)} ${extra}`,
        );
      }
    }
    const counts = report.summary[handler.handler];
    lines.push(
      `${handler.handler}: ${counts?.passed ?? 0} passed, ${counts?.failed ?? 0} failed, ${counts?.skipped ?? 0} skipped`,
      "",
    );
  }
  if (report.exhibit.naive && report.exhibit.reference) {
    lines.push(
      `Exhibit naive balance ${report.exhibit.naive.balanceMinor} (ledger sum ${report.exhibit.naive.ledgerSumMinor})`,
    );
    lines.push(
      `Exhibit reference balance ${report.exhibit.reference.balanceMinor} (ledger sum ${report.exhibit.reference.ledgerSumMinor})`,
    );
  }
  lines.push("", `Report ${report.id}`);
  return lines.join("\n");
}
