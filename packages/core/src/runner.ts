import { createHandlerClient } from "./http.js";
import { processorProfile } from "./processors.js";
import { SCENARIOS, scenarioDetail, unverifiedReasonFor } from "./scenarios.js";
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

  const profile = processorProfile(options.provider);
  const warnings = profile.signatureStatus === "unverified" && profile.unverifiedReason ? [profile.unverifiedReason] : [];
  if (profile.amountUnitStatus === "unverified") warnings.push(profile.amountNote);

  const scenarios: ScenarioResult[] = [];
  for (const scenario of selected) {
    const started = Date.now();
    const blocked = !profile.signsWithCandidate
      ? (profile.unverifiedReason ?? `${profile.displayName} is unverified. Skipped, not passed.`)
      : scenario.skipReasonFor?.(options.provider);
    if (blocked) {
      scenarios.push({
        id: scenario.id,
        title: scenario.title,
        summary: scenario.summary,
        booksImpact: scenario.booksImpact,
        findingIds: [...scenario.findingIds],
        status: "skipped",
        skipReason: blocked,
        durationMs: Date.now() - started,
        assertions: [],
      });
      continue;
    }
    const unverifiedReason = unverifiedReasonFor(options.provider, scenario.id);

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
    const assertionDetail = scenarioDetail(assertions);
    const detail = [assertionDetail, passed ? undefined : scenario.booksImpact].filter((part) => part).join(" — ");
    scenarios.push({
      id: scenario.id,
      title: scenario.title,
      summary: scenario.summary,
      booksImpact: scenario.booksImpact,
      findingIds: [...scenario.findingIds],
      status: passed ? "passed" : "failed",
      ...(unverifiedReason ? { unverified: true, unverifiedReason } : {}),
      durationMs: Date.now() - started,
      assertions,
      ...(detail ? { detail } : {}),
      ...(error ? { error } : {}),
    });
  }

  return { provider: options.provider, warnings, scenarios };
}
