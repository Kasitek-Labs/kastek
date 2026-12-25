import { billingRequest, withBillingActor } from "@/lib/billing-api";

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const input = await req.json();
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "PUT",
      `/admin/credit-packs/${encodeURIComponent(decodeURIComponent(key))}`,
      input,
    ),
  );
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  return withBillingActor(async (actor) =>
    billingRequest(
      actor,
      "DELETE",
      `/admin/credit-packs/${encodeURIComponent(decodeURIComponent(key))}`,
    ),
  );
}
