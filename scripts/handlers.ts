import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULTS } from "@wtc/core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface RunningHandler {
  name: string;
  url: string;
  pid: number | null;
  started: boolean;
}

async function handlerName(url: string): Promise<string | null> {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(400) });
    if (!response.ok) return null;
    const body = (await response.json()) as { handler?: string };
    return body.handler ?? null;
  } catch {
    return null;
  }
}

function spawnHandler(script: string, logName: string, env: Record<string, string>): number {
  mkdirSync(path.join(root, "logs"), { recursive: true });
  const log = openSync(path.join(root, "logs", logName), "a");
  const child = spawn(process.execPath, ["--import", "tsx", script], {
    cwd: root,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ["ignore", log, log],
  });
  child.unref();
  if (!child.pid) throw new Error(`failed to start ${script}`);
  return child.pid;
}

export async function ensureHandlers(): Promise<RunningHandler[]> {
  const naiveUrl = process.env.NAIVE_URL || DEFAULTS.naiveUrl;
  const referenceUrl = process.env.REFERENCE_URL || DEFAULTS.referenceUrl;
  const specs = [
    {
      name: "naive",
      url: naiveUrl,
      script: "apps/naive-handler/src/index.ts",
      log: "naive.log",
      env: { NAIVE_PORT: process.env.NAIVE_PORT || "4010" },
    },
    {
      name: "reference",
      url: referenceUrl,
      script: "apps/reference-handler/src/index.ts",
      log: "reference.log",
      env: {
        REFERENCE_PORT: process.env.REFERENCE_PORT || "4020",
        DATABASE_URL: process.env.DATABASE_URL || DEFAULTS.databaseUrl,
      },
    },
  ];

  const running: RunningHandler[] = [];
  for (const spec of specs) {
    const current = await handlerName(spec.url);
    if (current === spec.name) {
      running.push({ name: spec.name, url: spec.url, pid: null, started: false });
      continue;
    }
    if (current) {
      throw new Error(`${spec.url} is already served by "${current}", expected "${spec.name}"`);
    }
    const pid = spawnHandler(spec.script, spec.log, spec.env);
    const started = Date.now();
    let name: string | null = null;
    while (Date.now() - started < 15_000) {
      name = await handlerName(spec.url);
      if (name === spec.name) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (name !== spec.name) {
      throw new Error(`${spec.name} did not become healthy. See logs/${spec.log}`);
    }
    running.push({ name: spec.name, url: spec.url, pid, started: true });
  }
  return running;
}

export function stopHandlers(handlers: RunningHandler[]): void {
  for (const handler of handlers) {
    if (!handler.started || handler.pid === null) continue;
    try {
      process.kill(handler.pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
}

const invoked = process.argv[1]?.includes("handlers.ts");
if (invoked) {
  ensureHandlers()
    .then((handlers) => {
      for (const handler of handlers) {
        console.log(`${handler.name} ${handler.url}${handler.started ? " started" : " already running"}`);
      }
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exit(1);
    });
}
