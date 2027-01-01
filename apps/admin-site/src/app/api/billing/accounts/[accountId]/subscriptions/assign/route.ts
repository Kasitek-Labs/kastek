import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function POST(req: Request, { params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  const body = await req.json();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "POST",
      `/admin/accounts/${encodeURIComponent(decodeURIComponent(accountId))}/subscriptions/assign`,
      body,
    ),
  );
}
