import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  addCounts,
  adminToken,
  badgeSvg,
  countScenarios,
  formatReport,
  loadSecrets,
  plainLanguageSummary,
  PROVIDERS,
  runSuite,
  scenarioMap,
  shieldsBadge,
} from "@wtc/core";
import type { HandlerRun, ProviderName, Report } from "@wtc/core";

function flag(name: string): string[] {
  const values: string[] = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === `--${name}`) {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) values.push(next);
    } else if (token?.startsWith(`--${name}=`)) {
      values.push(token.slice(name.length + 3));
    }
  }
  return values;
}

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(`--${name}`);
}

function isProvider(value: string): value is ProviderName {
  return (PROVIDERS as readonly string[]).includes(value);
}

function usage(): void {
  const names = PROVIDERS.join("|");
  console.log(`Webhook Torture Chamber

Usage:
  wtc run --target <url> --provider ${names} [--scenario <id>] [--json <file>] [--plain] [--badge svg|shields]
  wtc map [--out scenarios.json]

Example:
  npx wtc run --target http://127.0.0.1:4020 --provider paystack
`);
}

async function writeText(file: string, contents: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, contents.endsWith("\n") ? contents : `${contents}\n`);
}

async function run(): Promise<void> {
  const [command] = process.argv.slice(2);
  if (command === "map") {
    const out = flag("out")[0];
    const body = `${JSON.stringify(scenarioMap(), null, 2)}\n`;
    if (out) {
      await writeText(out, body);
      console.log(`Wrote ${out}`);
    } else {
      process.stdout.write(body);
    }
    return;
  }
  if (command !== "run") {
    usage();
    process.exit(command === undefined || command === "--help" || command === "help" ? 0 : 1);
  }
  const target = flag("target")[0];
  const providers = flag("provider");
  const scenarios = flag("scenario");
  const jsonPath = flag("json")[0];
  const badge = flag("badge")[0];
  if (!target || providers.length === 0 || providers.some((provider) => !isProvider(provider))) {
    usage();
    process.exit(1);
  }
  if (badge && badge !== "svg" && badge !== "shields") {
    console.error("--badge must be svg or shields");
    process.exit(1);
  }

  const handler: HandlerRun = { handler: flag("label")[0] ?? "target", target, providers: [] };
  for (const provider of providers) {
    if (!isProvider(provider)) continue;
    handler.providers.push(
      await runSuite({
        target,
        provider,
        secrets: loadSecrets(),
        adminToken: flag("admin-token")[0] ?? adminToken(),
        ...(scenarios.length > 0 ? { scenarioIds: scenarios } : {}),
      }),
    );
  }

  const report: Report = {
    id: `rpt_cli_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    currency: "NGN",
    exhibit: {},
    handlers: [handler],
    summary: {
      [handler.handler]: addCounts(handler.providers.map((provider) => countScenarios(provider.scenarios))),
    },
  };
  console.log(formatReport(report));
  if (hasFlag("plain") || flag("plain").length > 0) {
    console.log("");
    console.log(plainLanguageSummary(report, handler.handler));
  }
  if (jsonPath) {
    await writeText(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`JSON ${jsonPath}`);
  }
  if (badge) {
    const counts = {
      passed: report.summary[handler.handler]?.passed ?? 0,
      failed: report.summary[handler.handler]?.failed ?? 0,
      scored: (report.summary[handler.handler]?.passed ?? 0) + (report.summary[handler.handler]?.failed ?? 0),
    };
    const body = badge === "svg" ? badgeSvg(counts) : `${JSON.stringify(shieldsBadge(counts), null, 2)}\n`;
    const badgePath = flag("badge-out")[0];
    if (badgePath) {
      await writeText(badgePath, body);
      console.log(`Badge ${badgePath}`);
    } else {
      process.stdout.write(body.endsWith("\n") ? body : `${body}\n`);
    }
  }
  const failed = handler.providers.some((provider) => provider.scenarios.some((scenario) => scenario.status === "failed"));
  if (failed) process.exit(1);
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
