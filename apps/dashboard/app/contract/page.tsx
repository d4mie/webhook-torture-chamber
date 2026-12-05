export const metadata = { title: "Verification contract · WTC" };

export default function ContractPage() {
  return (
    <main className="prose rise">
      <p className="kicker">Contract</p>
      <h1>Verification contract</h1>
      <p>
        The chamber does not guess what a handler did by reading its HTTP status alone. After each scenario it calls
        <code> GET /wtc/verify</code> and scores the snapshot. Sample handlers also expose a few harness routes so the
        suite can reset state and inject a timeout or a 500. Those harness routes are not part of a provider webhook.
      </p>
      <h2>Webhook</h2>
      <pre className="glass">{`POST /webhooks/:provider
provider = paystack | stripe | flutterwave

Raw body, signed with the provider's scheme.
2xx  accepted, including a duplicate the handler has already posted
401  signature missing, invalid, or outside the timestamp window
400  body is not a usable event
409  amount does not match the initialized transaction
422  unknown reference or unsupported currency
5xx  please retry. A correct handler has already made the retry a no-op.`}</pre>
      <h2>Harness</h2>
      <p>Every <code>/wtc/*</code> route requires the header <code>x-wtc-admin</code>.</p>
      <pre className="glass">{`POST /wtc/reset
POST /wtc/transactions   { reference, amountMinor, currency, provider }
POST /wtc/control        { delayMs?, failNext? }
GET  /wtc/verify`}</pre>
      <h2>Snapshot</h2>
      <pre className="glass">{`{
  "handler": "reference",
  "balanceMinor": 500000,
  "currency": "NGN",
  "ledgerSumMinor": 0,
  "ledger": [
    { "account": "psp_clearing", "direction": "debit", "amountMinor": 500000 },
    { "account": "merchant_payable", "direction": "credit", "amountMinor": 500000 }
  ],
  "transactions": [{ "reference": "ref_exhibit", "status": "success" }],
  "processedEventIds": ["paystack:charge.success:9001"],
  "rejections": []
}`}</pre>
      <p>
        <code>balanceMinor</code> is the merchant&apos;s payable balance in kobo. <code>ledgerSumMinor</code> treats
        debits as positive and credits as negative. A double-entry book is exactly zero. ₦5,000 is 500000 kobo.
        Flutterwave sends that same amount as 5000 in the webhook body; the parser converts it.
      </p>
    </main>
  );
}
