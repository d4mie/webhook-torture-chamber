import { PROVIDERS } from "@wtc/core";
import type { ProviderName, Report, ScenarioResult } from "@wtc/core";

export const HANDLER_ORDER = [
  { key: "naive", label: "Naive", port: ":4010" },
  { key: "reference", label: "Reference", port: ":4020" },
] as const;

export const PROVIDER_LABEL: Record<ProviderName, string> = {
  paystack: "Paystack",
  stripe: "Stripe",
  flutterwave: "Flutterwave",
  monnify: "Monnify",
  squad: "Squad",
  opay: "OPay",
  moniepoint: "Moniepoint",
};

export type Verdict = "pass" | "fail" | "skip" | "unverified" | "none";

export function verdictOf(scenario: ScenarioResult | undefined): Verdict {
  if (!scenario) return "none";
  if (scenario.status === "failed") return "fail";
  if (scenario.status === "skipped") return "skip";
  if (scenario.unverified) return "unverified";
  return "pass";
}

export function isProvider(value: string | undefined): value is ProviderName {
  return !!value && (PROVIDERS as readonly string[]).includes(value);
}

export function scenariosFor(report: Report, handler: string, provider: ProviderName): ScenarioResult[] {
  return (
    report.handlers.find((item) => item.handler === handler)?.providers.find((item) => item.provider === provider)
      ?.scenarios ?? []
  );
}

/** Scenario ids and titles in run order, across every handler and provider. */
export function scenarioIndex(report: Report): { id: string; title: string; summary: string }[] {
  const seen = new Map<string, { id: string; title: string; summary: string }>();
  for (const handler of report.handlers) {
    for (const provider of handler.providers) {
      for (const scenario of provider.scenarios) {
        if (!seen.has(scenario.id)) seen.set(scenario.id, { id: scenario.id, title: scenario.title, summary: scenario.summary });
      }
    }
  }
  return [...seen.values()];
}
