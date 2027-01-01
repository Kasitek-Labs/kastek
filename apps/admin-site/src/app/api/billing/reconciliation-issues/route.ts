import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const query = url.searchParams.toString();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "GET",
      `/admin/reconciliation-issues${query ? `?${query}` : ""}`,
    ),
  );
}
