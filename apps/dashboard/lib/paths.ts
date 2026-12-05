import { existsSync } from "node:fs";
import path from "node:path";

export function repoRoot(): string {
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), ".."),
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "docker-compose.yml"))) return candidate;
  }
  return path.resolve(process.cwd(), "../..");
}

export function reportsDir(): string {
  return path.join(repoRoot(), "reports");
}
