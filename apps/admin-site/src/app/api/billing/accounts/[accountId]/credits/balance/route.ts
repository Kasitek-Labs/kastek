import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function POST(req: Request, { params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  const input = await req.json();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "POST",
      `/admin/accounts/${encodeURIComponent(decodeURIComponent(accountId))}/credits/balance`,
      {
        product: input.product ?? "kasitek",
        targetBalance: input.targetBalance,
        reason: input.reason,
        reference: input.reference,
        idempotencyKey: input.idempotencyKey,
      },
    ),
  );
}
