export type ProviderName =
  | "paystack"
  | "stripe"
  | "flutterwave"
  | "monnify"
  | "squad"
  | "opay"
  | "moniepoint";

export const PROVIDERS: readonly ProviderName[] = [
  "paystack",
  "stripe",
  "flutterwave",
  "monnify",
  "squad",
  "opay",
  "moniepoint",
];

export type FinancialKind =
  | "charge.pending"
  | "charge.success"
  | "charge.failed"
  | "refund"
  | "transfer.success"
  | "transfer.failed"
  | "transfer.reversed";

export type EventKind = FinancialKind | "unknown" | "malformed";

export type TxStatus = "initialized" | "pending" | "success" | "failed" | "refunded" | "reversed";

export type SignatureMode = "valid" | "invalid" | "missing";

export interface ChamberSecrets {
  paystackSecretKey: string;
  paystackWebhookSecret: string;
  paystackKeyId: string;
  stripeWebhookSecret: string;
  flutterwaveSecretHash: string;
  /** Monnify client secret. The signature scheme itself is unverified; see processors.ts. */
  monnifyClientSecret: string;
  /** Squad secret key. Signs the card webhook as HMAC-SHA512, uppercase hex. */
  squadSecretKey: string;
  /** OPay secret key. HMAC-SHA3-512 of the documented canonical string. */
  opaySecretKey: string;
  /** Reject timestamped signatures, and a Paystack legacy header with an old paid_at, further than this many seconds away. */
  toleranceSeconds: number;
}

export interface DeliveryRequest {
  provider: ProviderName;
  kind: EventKind;
  /** Stable provider object id. Retries of the same event reuse it. */
  providerObjectId: string;
  reference: string;
  /** Integer minor units (kobo). Flutterwave's builder converts this to naira. */
  amountMinor: number;
  /** Unix seconds written into the payload (paid_at / created). */
  occurredAt: number;
  /** Unix seconds used as the signature timestamp. Defaults to occurredAt. */
  signedAt?: number;
  signature: SignatureMode;
  /** Used when kind is "unknown". */
  unknownType?: string;
  /**
   * Paystack only. `legacy-only` sends x-paystack-signature and omits Paystack-Signature.
   * That header has no clock, so a handler must also look at paid_at.
   */
  headerMode?: "default" | "legacy-only";
}

export interface SignedDelivery {
  body: string;
  headers: Record<string, string>;
}

export type SignatureVerdict =
  | { ok: true; scheme: string }
  | { ok: false; reason: "missing" | "invalid" | "stale" };

export interface ParsedEvent {
  ok: true;
  eventId: string;
  kind: FinancialKind | "unknown";
  rawType: string;
  reference: string | null;
  amountMinor: number | null;
  currency: string | null;
}

export interface ParseFailure {
  ok: false;
  error: "malformed";
  detail: string;
}

export type ParseResult = ParsedEvent | ParseFailure;

export interface LedgerLeg {
  account: "psp_clearing" | "merchant_payable";
  direction: "debit" | "credit";
  amountMinor: number;
}

export interface Posting {
  eventId: string;
  legs: readonly [LedgerLeg, LedgerLeg];
}

export interface TxState {
  status: TxStatus;
  refundRequested: boolean;
  refundEventId: string | null;
  chargePosted: boolean;
  refundPosted: boolean;
}

export interface Decision {
  state: TxState;
  postings: Posting[];
  note: string;
}

export interface LedgerLine {
  id: string;
  reference: string;
  eventId: string;
  account: string;
  direction: "debit" | "credit";
  amountMinor: number;
  currency: string;
}

export interface TransactionView {
  reference: string;
  provider: string;
  expectedAmountMinor: number;
  currency: string;
  status: string;
  refundRequested: boolean;
  chargePosted: boolean;
  refundPosted: boolean;
}

export interface RejectionView {
  kind: string;
  detail: string;
}

/** What GET /wtc/verify returns. Both sample handlers speak this shape. */
export interface VerifySnapshot {
  handler: string;
  balanceMinor: number;
  currency: string;
  /** Debits positive, credits negative. A double-entry book is exactly 0. */
  ledgerSumMinor: number;
  ledger: LedgerLine[];
  transactions: TransactionView[];
  processedEventIds: string[];
  rejections: RejectionView[];
  /**
   * Highest number of webhook requests inside the handler at once since the last reset.
   * Sample handlers set this so the concurrency test can prove overlap. A handler under
   * test may omit it; scenarios do not score it.
   */
  inFlightPeak?: number;
}

export interface Assertion {
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
}

export interface ScenarioResult {
  id: string;
  title: string;
  summary: string;
  /** What the books look like if a handler fails this check. */
  booksImpact: string;
  /** Finding ids this scenario is there to prevent. See findings.ts. */
  findingIds: string[];
  status: "passed" | "failed" | "skipped";
  skipReason?: string;
  /**
   * The check ran, but the processor profile is not fully verified from public docs.
   * A pass here is not a pass. formatReport and the plain summary say so.
   */
  unverified?: boolean;
  unverifiedReason?: string;
  durationMs: number;
  assertions: Assertion[];
  detail?: string;
  error?: string;
}

export interface ProviderRun {
  provider: ProviderName;
  /** Plain warnings that must be printed. Unverified profiles always set this. */
  warnings: string[];
  scenarios: ScenarioResult[];
}

export interface HandlerRun {
  handler: string;
  target: string;
  providers: ProviderRun[];
}

export interface Exhibit {
  handler: string;
  provider: ProviderName;
  reference: string;
  balanceMinor: number;
  ledgerSumMinor: number;
  ledger: LedgerLine[];
  deliveries: number;
}

export interface Counts {
  passed: number;
  failed: number;
  skipped: number;
}

export interface Report {
  id: string;
  createdAt: string;
  currency: "NGN";
  exhibit: Record<string, Exhibit>;
  handlers: HandlerRun[];
  summary: Record<string, Counts>;
}

export const CHARGE_AMOUNT_MINOR = 500_000;
export const MISMATCH_AMOUNT_MINOR = 750_000;

export const DEFAULTS = {
  naiveUrl: "http://127.0.0.1:4010",
  referenceUrl: "http://127.0.0.1:4020",
  adminToken: "dev-admin-token",
  databaseUrl: "postgres://wtc:wtc@localhost:5432/wtc",
  concurrency: 8,
  toleranceSeconds: 300,
} as const;
