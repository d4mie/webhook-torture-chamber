import type { Metadata } from "next";
import type { ReactNode } from "react";

import { CopyButton } from "../../components/CopyChip";

export const metadata: Metadata = { title: "Verification contract" };

const WEBHOOK = `POST /webhooks/:provider
provider = paystack | stripe | flutterwave | monnify | squad | opay | moniepoint

Raw body, signed with the provider's scheme.
2xx  accepted, including a duplicate the handler has already posted
401  signature missing, invalid, or outside the timestamp window
400  body is not a usable event
409  amount does not match the initialized transaction
422  unknown reference or unsupported currency
5xx  please retry. A correct handler has already made the retry a no-op.`;

const HARNESS = `POST /wtc/reset
POST /wtc/transactions   { reference, amountMinor, currency, provider }
POST /wtc/control        { delayMs?, failNext? }
GET  /wtc/verify`;

const SNAPSHOT = `{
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
}`;

const SECTIONS = [
  { id: "webhook", title: "Webhook" },
  { id: "harness", title: "Harness" },
  { id: "snapshot", title: "Snapshot" },
];

function Heading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="anchor-heading">
      <a href={`#${id}`} className="anchor" aria-label={`Link to ${id} section`}>
        #
      </a>
      {children}
    </h2>
  );
}

function CodeBlock({ label, lang, code }: { label: string; lang: string; code: string }) {
  return (
    <figure className="code m-inset">
      <figcaption>
        <span className="mono">{lang}</span>
        <CopyButton text={code} label={label} />
      </figcaption>
      <pre className="mono" tabIndex={0} aria-label={label}>
        {code}
      </pre>
    </figure>
  );
}

export default function ContractPage() {
  return (
    <div className="page docs">
      <article className="prose reveal">
        <p className="eyebrow">Contract</p>
        <h1>Verification contract</h1>
        <p className="lede">
          The chamber does not guess what a handler did by reading its HTTP status alone. After each scenario it calls{" "}
          <code>GET /wtc/verify</code> and scores the snapshot.
        </p>
        <nav className="toc" aria-label="On this page">
          <span className="eyebrow">On this page</span>
          <ul>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <p>
          Sample handlers also expose a few harness routes so the suite can reset state and inject a timeout or a 500.
          Those harness routes are not part of a provider webhook.
        </p>

        <Heading id="webhook">Webhook</Heading>
        <p>One route per provider. The status code tells the chamber how the handler classified the delivery.</p>
        <CodeBlock label="webhook contract" lang="http" code={WEBHOOK} />

        <Heading id="harness">Harness</Heading>
        <p>
          Every <code>/wtc/*</code> route requires the header <code>x-wtc-admin</code>.
        </p>
        <CodeBlock label="harness routes" lang="http" code={HARNESS} />

        <Heading id="snapshot">Snapshot</Heading>
        <p>
          What <code>GET /wtc/verify</code> returns. Both sample handlers speak this shape.
        </p>
        <CodeBlock label="snapshot example" lang="json" code={SNAPSHOT} />
        <p>
          <code>balanceMinor</code> is the merchant&apos;s payable balance in kobo. <code>ledgerSumMinor</code> treats
          debits as positive and credits as negative. A double-entry book is exactly zero. ₦5,000 is 500000 kobo.
          Flutterwave sends that same amount as 5000 in the webhook body; the parser converts it.
        </p>
      </article>
    </div>
  );
}
