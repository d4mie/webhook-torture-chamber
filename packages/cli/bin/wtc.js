#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.join(here, "..", "src", "main.ts");

let tsxPackage;
try {
  tsxPackage = path.dirname(require.resolve("tsx/package.json"));
} catch {
  console.error("tsx is not installed. Run npm install from the repository root.");
  process.exit(1);
}

const child = spawn(
  process.execPath,
  ["--import", path.join(tsxPackage, "dist", "esm", "index.mjs"), entry, ...process.argv.slice(2)],
  { stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 1));
