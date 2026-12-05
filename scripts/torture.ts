import path from "node:path";
import { fileURLToPath } from "node:url";

import { assessChamber, formatReport, runChamber } from "@wtc/core";

import { ensureHandlers, stopHandlers } from "./handlers.js";
import { migrate } from "./migrate.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main(): Promise<void> {
  await migrate();
  const handlers = await ensureHandlers();
  const stopWhenDone = process.env.CI === "true" || process.argv.includes("--ci");
  try {
    const report = await runChamber({ reportsDir: path.join(root, "reports") });
    console.log(formatReport(report));
    console.log(`JSON  ${path.join("reports", `${report.id}.json`)}`);
    console.log(`Page  http://localhost:3000/reports/${report.id}`);
    const problems = assessChamber(report);
    if (problems.length > 0) {
      console.error("\nChamber expectations were not met:");
      for (const problem of problems) console.error(`- ${problem}`);
      process.exitCode = 1;
    }
  } finally {
    if (stopWhenDone) stopHandlers(handlers);
    else console.log("\nHandlers left running. Dashboard: npm run dev");
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
