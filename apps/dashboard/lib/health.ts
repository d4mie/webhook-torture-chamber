import { DEFAULTS } from "@wtc/core";

export interface HandlerHealth {
  naive: boolean;
  reference: boolean;
}

async function up(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/health`, { cache: "no-store", signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function handlerHealth(): Promise<HandlerHealth> {
  const naiveUrl = process.env.NAIVE_URL || DEFAULTS.naiveUrl;
  const referenceUrl = process.env.REFERENCE_URL || DEFAULTS.referenceUrl;
  const [naive, reference] = await Promise.all([up(naiveUrl), up(referenceUrl)]);
  return { naive, reference };
}
