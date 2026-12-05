import type { DeliveryRequest, SignedDelivery, VerifySnapshot } from "./types.js";
import { buildDelivery } from "./build.js";
import type { ChamberSecrets } from "./types.js";

export interface DeliveryResult {
  status: number | null;
  body: string;
  aborted: boolean;
}

export interface HandlerClient {
  reset(): Promise<void>;
  initTransaction(input: { reference: string; amountMinor: number; provider: string }): Promise<void>;
  control(input: { delayMs?: number; failNext?: number }): Promise<void>;
  verify(): Promise<VerifySnapshot>;
  deliver(request: DeliveryRequest, options?: { timeoutMs?: number }): Promise<DeliveryResult>;
}

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  return text.slice(0, 500);
}

export function createHandlerClient(options: {
  target: string;
  adminToken: string;
  secrets: ChamberSecrets;
}): HandlerClient {
  const root = options.target.replace(/\/$/, "");

  async function admin(path: string, method: "GET" | "POST", body?: unknown): Promise<Response> {
    const response = await fetch(`${root}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-wtc-admin": options.adminToken,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${method} ${path} returned ${response.status}: ${await readError(response)}`);
    }
    return response;
  }

  return {
    async reset() {
      await admin("/wtc/reset", "POST", {});
    },
    async initTransaction(input) {
      await admin("/wtc/transactions", "POST", {
        reference: input.reference,
        amountMinor: input.amountMinor,
        currency: "NGN",
        provider: input.provider,
      });
    },
    async control(input) {
      await admin("/wtc/control", "POST", input);
    },
    async verify() {
      const response = await admin("/wtc/verify", "GET");
      const snapshot = (await response.json()) as VerifySnapshot;
      if (typeof snapshot.balanceMinor !== "number" || !Array.isArray(snapshot.ledger)) {
        throw new Error("handler verify payload is not a VerifySnapshot");
      }
      return snapshot;
    },
    async deliver(request, deliverOptions) {
      const signed: SignedDelivery = buildDelivery(request, options.secrets);
      const timeoutMs = deliverOptions?.timeoutMs ?? 5_000;
      try {
        const response = await fetch(`${root}/webhooks/${request.provider}`, {
          method: "POST",
          headers: signed.headers,
          body: signed.body,
          signal: AbortSignal.timeout(timeoutMs),
        });
        return { status: response.status, body: await response.text(), aborted: false };
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        const aborted = name === "TimeoutError" || name === "AbortError";
        return { status: null, body: "", aborted };
      }
    },
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
