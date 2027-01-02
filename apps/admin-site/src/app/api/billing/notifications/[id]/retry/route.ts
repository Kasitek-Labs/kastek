import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "POST",
      `/admin/notifications/${encodeURIComponent(decodeURIComponent(id))}/retry`,
      {},
    ),
  );
}
