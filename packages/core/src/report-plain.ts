import { countScenarios } from "./chamber.js";
import type { Report, ScenarioResult } from "./types.js";

function allScenarios(report: Report, handlerName: string): ScenarioResult[] {
  const handler = report.handlers.find((item) => item.handler === handlerName);
  if (!handler) return [];
  return handler.providers.flatMap((provider) => provider.scenarios);
}

/**
 * A short summary a business owner can read.
 * Unverified passes are not counted as passes. Skips are named.
 */
export function plainLanguageSummary(report: Report, handlerName: string): string {
  const handler = report.handlers.find((item) => item.handler === handlerName);
  if (!handler) return `${handlerName} was not in this run.`;

  const scenarios = allScenarios(report, handlerName);
  const counts = countScenarios(scenarios);
  const scored = counts.passed + counts.failed;
  const lines: string[] = [];

  if (scored === 0) {
    lines.push("No verified check was scored.");
  } else if (counts.failed === 0) {
    lines.push(`Your checkout passed ${counts.passed} of ${scored} checks.`);
  } else {
    const losses = [...new Set(scenarios.filter((scenario) => scenario.status === "failed").map((scenario) => scenario.booksImpact))];
    const noun = counts.failed === 1 ? "One could lose you money" : `${counts.failed} could lose you money`;
    lines.push(`Your checkout passed ${counts.passed} of ${scored} checks. ${noun}: ${losses.join(" ")}`);
  }

  const skips = scenarios.filter((scenario) => scenario.status === "skipped" && scenario.skipReason);
  if (skips.length > 0) {
    const reasons = [...new Set(skips.map((scenario) => scenario.skipReason ?? ""))];
    lines.push(`Skipped, not passed: ${reasons.join(" ")}`);
  }

  const unverified = scenarios.filter((scenario) => scenario.unverified && scenario.unverifiedReason);
  if (unverified.length > 0) {
    const reasons = [...new Set(unverified.map((scenario) => scenario.unverifiedReason ?? ""))];
    lines.push(
      `${unverified.length} check${unverified.length === 1 ? "" : "s"} used an unverified processor profile and ${unverified.length === 1 ? "is" : "are"} not counted as a pass. ${reasons.join(" ")}`,
    );
  }

  for (const provider of handler.providers) {
    for (const warning of provider.warnings) {
      if (!lines.some((line) => line.includes(warning))) lines.push(warning);
    }
  }

  return lines.join("\n");
}
