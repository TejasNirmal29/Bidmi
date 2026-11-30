import pg from "pg";
import {
  PostgresUpgradeQuoteLedgerRepository,
  UpgradeQuoteLedgerService,
  type AuthenticatedBillingActor,
  type DemonstrationQuoteInput,
} from "../src/modules/billing/services/upgrade-quote-ledger.service.mts";

const payload = JSON.parse(await new Promise<string>((resolve) => {
  let input = "";
  process.stdin.setEncoding("utf8").on("data", (chunk) => { input += chunk; });
  process.stdin.on("end", () => resolve(input));
})) as {
  actor: AuthenticatedBillingActor;
  quote: DemonstrationQuoteInput;
  reservation?: { quoteId: string; attributionId: string; amountMinor: number; currency: string; idempotencyKey: string };
};
payload.quote.quoteInstant = new Date(payload.quote.quoteInstant);
payload.quote.expiresAt = new Date(payload.quote.expiresAt);
payload.quote.sourcePeriodStart = new Date(payload.quote.sourcePeriodStart);
payload.quote.sourcePeriodEnd = new Date(payload.quote.sourcePeriodEnd);

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
try {
  const service = new UpgradeQuoteLedgerService(
    new PostgresUpgradeQuoteLedgerRepository(pool),
    { async verify() { return null; } },
    {
      demonstrationQuotePersistence: true,
      verifiedPaymentAttribution: false,
      creditReservation: true,
      authoritativeQuote: false,
      paymentCreation: false,
      providerMutation: false,
      invoiceIssuance: false,
    },
  );
  const quote = await service.createDemonstrationQuote(payload.actor, payload.quote);
  const reservation = payload.reservation ? await service.reserveCredit(payload.actor, payload.reservation) : null;
  process.stdout.write(JSON.stringify({ quoteId: quote.id, status: quote.status, authoritative: quote.authoritative, chargeable: quote.chargeable, reservation }));
} finally {
  await pool.end();
}
