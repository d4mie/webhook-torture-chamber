import { createHandlerClient } from "./http.js";
import { SCENARIOS, scenarioDetail } from "./scenarios.js";
import type { ScenarioContext } from "./scenarios.js";
import type { ChamberSecrets, ProviderName, ProviderRun, ScenarioResult } from "./types.js";

export async function runSuite(options: {
  target: string;
  provider: ProviderName;
  secrets: ChamberSecrets;
  adminToken: string;
  scenarioIds?: string[];
  now?: () => number;
}): Promise<ProviderRun> {
  const client = createHandlerClient({
    target: options.target,
    adminToken: options.adminToken,
    secrets: options.secrets,
  });
  const now = options.now ?? (() => Date.now());
  const selected = options.scenarioIds
    ? SCENARIOS.filter((scenario) => options.scenarioIds?.includes(scenario.id))
    : SCENARIOS;

  const scenarios: ScenarioResult[] = [];
  for (const scenario of selected) {
    const started = Date.now();
    if (scenario.applies && !scenario.applies(options.provider)) {
      scenarios.push({
        id: scenario.id,
        title: scenario.title,
        summary: scenario.summary,
        status: "skipped",
        skipReason: scenario.skipReason,
        durationMs: Date.now() - started,
        assertions: [],
      });
      continue;
    }

    const assertions = [];
    const ctx: ScenarioContext = {
      provider: options.provider,
      now,
      reset: () => client.reset(),
      initTransaction: (reference, amountMinor) =>
        client.initTransaction({
          reference,
          amountMinor: amountMinor ?? 500_000,
          provider: options.provider,
        }),
      control: (input) => client.control(input),
      verify: () => client.verify(),
      deliver: async (request, deliverOptions) => {
        const result = await client.deliver(request, deliverOptions);
        return { status: result.status, aborted: result.aborted };
      },
      check(name, passed, expected, actual) {
        assertions.push({ name, passed, expected, actual });
      },
    };

    let error: string | undefined;
    try {
      await scenario.run(ctx);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      assertions.push({
        name: "scenario completed",
        passed: false,
        expected: "no throw",
        actual: error,
      });
    }

    const passed = assertions.length > 0 && assertions.every((assertion) => assertion.passed);
    scenarios.push({
      id: scenario.id,
      title: scenario.title,
      summary: scenario.summary,
      status: passed ? "passed" : "failed",
      durationMs: Date.now() - started,
      assertions,
      detail: scenarioDetail(assertions),
      ...(error ? { error } : {}),
    });
  }

  return { provider: options.provider, scenarios };
}
