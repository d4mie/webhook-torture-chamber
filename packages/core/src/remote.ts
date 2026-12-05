import type { ProviderName } from "./types.js";

export interface RemoteVerification {
  amountMinor: number;
  currency: string;
  status: string;
}

/**
 * Confirms a webhook against the provider's own API.
 * The reference handler uses the merchant's initialized transaction by default.
 * Swap in PaystackApiVerifier when a test secret exists.
 */
export interface TransactionVerifier {
  verify(input: { provider: ProviderName; reference: string }): Promise<RemoteVerification>;
}

/** Trusts the signed payload's amount. Used when no provider API is configured. */
export class LocalTrustVerifier implements TransactionVerifier {
  constructor(private readonly amountMinor: number, private readonly currency = "NGN", private readonly status = "success") {}

  async verify(): Promise<RemoteVerification> {
    return { amountMinor: this.amountMinor, currency: this.currency, status: this.status };
  }
}

/**
 * GET https://api.paystack.co/transaction/verify/:reference
 * Amounts in that response are kobo, same as the webhook.
 */
export class PaystackApiVerifier implements TransactionVerifier {
  constructor(
    private readonly secretKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly baseUrl = "https://api.paystack.co",
  ) {}

  async verify(input: { provider: ProviderName; reference: string }): Promise<RemoteVerification> {
    if (input.provider !== "paystack") {
      throw new Error("PaystackApiVerifier only verifies Paystack references");
    }
    const response = await this.fetchImpl(
      `${this.baseUrl}/transaction/verify/${encodeURIComponent(input.reference)}`,
      { headers: { Authorization: `Bearer ${this.secretKey}` } },
    );
    if (!response.ok) {
      throw new Error(`Paystack verify failed with ${response.status}`);
    }
    const payload = (await response.json()) as {
      data?: { amount?: number; currency?: string; status?: string };
    };
    const amount = payload.data?.amount;
    const currency = payload.data?.currency;
    const status = payload.data?.status;
    if (typeof amount !== "number" || typeof currency !== "string" || typeof status !== "string") {
      throw new Error("Paystack verify response is missing amount, currency, or status");
    }
    return { amountMinor: amount, currency: currency.toUpperCase(), status };
  }
}
