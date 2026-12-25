import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ versionId: string }> },
) {
  const { versionId } = await params;
  const input = await req.json();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "PUT",
      `/admin/plan-versions/${encodeURIComponent(decodeURIComponent(versionId))}/provider-prices`,
      input,
    ),
  );
}
