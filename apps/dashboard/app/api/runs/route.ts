import { assessChamber, runChamber } from "@wtc/core";

import { handlerHealth } from "../../../lib/health";
import { reportsDir } from "../../../lib/paths";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST() {
  const health = await handlerHealth();
  if (!health.naive || !health.reference) {
    return Response.json(
      { error: "Both handlers must be running. Start them with npm run torture or npm run handlers." },
      { status: 503 },
    );
  }
  try {
    const report = await runChamber({ reportsDir: reportsDir() });
    const problems = assessChamber(report);
    return Response.json({ id: report.id, summary: report.summary, problems });
  } catch (error) {
    const message = error instanceof Error ? error.message : "run failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
