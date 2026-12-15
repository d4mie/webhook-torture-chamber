import { FINDINGS, FINDING_IDS } from "./findings.js";
import { PROCESSORS } from "./processors.js";
import { SCENARIOS } from "./scenarios.js";
import { PROVIDERS } from "./types.js";
import type { ProviderName } from "./types.js";

export interface ScenarioMapEntry {
  id: string;
  description: string;
  booksImpact: string;
  findingIds: string[];
  /** Processors this scenario scores. */
  processors: ProviderName[];
  /** Processors it does not score, with the sentence the run prints. */
  skipped: { processor: ProviderName; reason: string }[];
}

export interface ScenarioMap {
  /** Finding ids. reconcile-ng ids are copied; the rest are defined here for that project to adopt. */
  findings: { id: string; source: string; plain: string; books: string }[];
  processors: {
    id: ProviderName;
    displayName: string;
    signatureStatus: "verified" | "unverified";
    amountUnit: "minor" | "major";
    amountUnitStatus: "verified" | "unverified";
    signsWithCandidate: boolean;
    docUrls: string[];
  }[];
  scenarios: ScenarioMapEntry[];
}

/** Machine-readable map of scenario id → finding. Generated from the catalogue, not hand-copied. */
export function scenarioMap(): ScenarioMap {
  return {
    findings: FINDING_IDS.map((id) => {
      const finding = FINDINGS[id];
      return { id: finding.id, source: finding.source, plain: finding.plain, books: finding.books };
    }),
    processors: PROVIDERS.map((id) => {
      const profile = PROCESSORS[id];
      return {
        id,
        displayName: profile.displayName,
        signatureStatus: profile.signatureStatus,
        amountUnit: profile.amountUnit,
        amountUnitStatus: profile.amountUnitStatus,
        signsWithCandidate: profile.signsWithCandidate,
        docUrls: [...profile.docUrls],
      };
    }),
    scenarios: SCENARIOS.map((scenario) => {
      const processors: ProviderName[] = [];
      const skipped: { processor: ProviderName; reason: string }[] = [];
      for (const provider of PROVIDERS) {
        const profile = PROCESSORS[provider];
        if (!profile.signsWithCandidate) {
          skipped.push({
            processor: provider,
            reason: profile.unverifiedReason ?? `${profile.displayName} is unverified. Skipped, not passed.`,
          });
          continue;
        }
        const reason = scenario.skipReasonFor?.(provider);
        if (reason) skipped.push({ processor: provider, reason });
        else processors.push(provider);
      }
      return {
        id: scenario.id,
        description: scenario.summary,
        booksImpact: scenario.booksImpact,
        findingIds: [...scenario.findingIds],
        processors,
        skipped,
      };
    }),
  };
}
