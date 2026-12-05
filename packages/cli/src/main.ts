import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { addCounts, adminToken, countScenarios, formatReport, loadSecrets, PROVIDERS, runSuite } from "@wtc/core";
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

function isProvider(value: string): value is ProviderName {
  return (PROVIDERS as readonly string[]).includes(value);
}

function usage(): void {
  console.log(`Webhook Torture Chamber

Usage:
  wtc run --target <url> --provider paystack|stripe|flutterwave [--scenario <id>] [--json <file>]

Example:
  npx wtc run --target http://127.0.0.1:4020 --provider paystack
`);
}

async function run(): Promise<void> {
  const [command] = process.argv.slice(2);
  if (command !== "run") {
    usage();
    process.exit(command === undefined || command === "--help" || command === "help" ? 0 : 1);
  }
  const target = flag("target")[0];
  const providers = flag("provider");
  const scenarios = flag("scenario");
  const jsonPath = flag("json")[0];
  if (!target || providers.length === 0 || providers.some((provider) => !isProvider(provider))) {
    usage();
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
  if (jsonPath) {
    await mkdir(path.dirname(path.resolve(jsonPath)), { recursive: true });
    await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`JSON ${jsonPath}`);
  }
  const failed = handler.providers.some((provider) => provider.scenarios.some((scenario) => scenario.status === "failed"));
  if (failed) process.exit(1);
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
