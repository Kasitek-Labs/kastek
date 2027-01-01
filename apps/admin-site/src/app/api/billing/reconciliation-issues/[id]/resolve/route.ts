import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "POST",
      `/admin/reconciliation-issues/${encodeURIComponent(decodeURIComponent(id))}/resolve`,
      body,
    ),
  );
}
