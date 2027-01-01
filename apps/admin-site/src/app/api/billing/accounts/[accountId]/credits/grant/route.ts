import { billingRequest, withBillingActor } from "@/lib/billing-api";

const SOURCES = new Set(["PLAN", "TRIAL", "PURCHASE", "REFERRAL", "MIGRATION", "PROMOTION", "ADJUSTMENT"]);

export async function POST(req: Request, { params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  const input = await req.json();
  const source =
    input.source === "PROMOTIONAL"
      ? "PROMOTION"
      : input.source === "MANUAL" || input.source === "COMPENSATION"
        ? "ADJUSTMENT"
        : SOURCES.has(input.source)
          ? input.source
          : "ADJUSTMENT";
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "POST",
      `/admin/accounts/${encodeURIComponent(decodeURIComponent(accountId))}/credits/grant`,
      {
        product: input.product ?? "kasitek",
        amount: input.amount,
        source,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason,
        reference: input.reference,
        idempotencyKey: input.idempotencyKey,
        metadata: input.metadata ?? {},
      },
    ),
  );
}
