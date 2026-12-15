import type { ChamberSecrets } from "./types.js";
import { DEFAULTS } from "./types.js";

/** Fake local secrets. Real keys, when you have them, come from the environment. */
export const LOCAL_SECRETS: ChamberSecrets = {
  paystackSecretKey: "sk_test_wtc_local_only",
  paystackWebhookSecret: "whsec_wtc_paystack_local_only",
  paystackKeyId: "whk_wtc_local",
  stripeWebhookSecret: "whsec_wtc_stripe_local_only",
  flutterwaveSecretHash: "wtc_flw_hash_local_only",
  monnifyClientSecret: "wtc_monnify_client_secret_local_only",
  squadSecretKey: "wtc_squad_secret_local_only",
  opaySecretKey: "wtc_opay_secret_local_only",
  toleranceSeconds: DEFAULTS.toleranceSeconds,
};

export function loadSecrets(env: NodeJS.ProcessEnv = process.env): ChamberSecrets {
  const tolerance = Number(env.WTC_TOLERANCE_SECONDS ?? DEFAULTS.toleranceSeconds);
  return {
    paystackSecretKey: env.PAYSTACK_SECRET_KEY || LOCAL_SECRETS.paystackSecretKey,
    paystackWebhookSecret: env.PAYSTACK_WEBHOOK_SECRET || LOCAL_SECRETS.paystackWebhookSecret,
    paystackKeyId: env.PAYSTACK_KEY_ID || LOCAL_SECRETS.paystackKeyId,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || LOCAL_SECRETS.stripeWebhookSecret,
    flutterwaveSecretHash: env.FLUTTERWAVE_SECRET_HASH || LOCAL_SECRETS.flutterwaveSecretHash,
    monnifyClientSecret: env.MONNIFY_CLIENT_SECRET || LOCAL_SECRETS.monnifyClientSecret,
    squadSecretKey: env.SQUAD_SECRET_KEY || LOCAL_SECRETS.squadSecretKey,
    opaySecretKey: env.OPAY_SECRET_KEY || LOCAL_SECRETS.opaySecretKey,
    toleranceSeconds: Number.isFinite(tolerance) && tolerance > 0 ? tolerance : DEFAULTS.toleranceSeconds,
  };
}

export function adminToken(env: NodeJS.ProcessEnv = process.env): string {
  return env.WTC_ADMIN_TOKEN || DEFAULTS.adminToken;
}
