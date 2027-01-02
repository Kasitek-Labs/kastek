import { billingJson, withBillingActor } from "@/lib/billing-api";

export async function GET(_req: Request, { params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  return withBillingActor(async (actor) => {
    const id = encodeURIComponent(decodeURIComponent(accountId));
    const result = await billingJson<{
      credits: {
        balance: string;
        reserved: string;
        frozen?: string;
        available: string;
      };
      grants: Array<Record<string, unknown>>;
      ledger: Array<Record<string, unknown> & { type?: string }>;
    }>(actor, "GET", `/admin/accounts/${id}/credits`);
    return Response.json({
      accountId,
      orgId: accountId,
      balance: Number(result.credits.balance),
      reservedBalance: Number(result.credits.reserved),
      frozenBalance: Number(result.credits.frozen ?? 0),
      availableBalance: Number(result.credits.available),
      grants: result.grants,
      ledger: result.ledger.map((entry) => ({
        ...entry,
        entryType: entry.entryType ?? entry.type ?? "adjustment",
        sourceType: entry.sourceType ?? entry.product ?? null,
      })),
    });
  });
}
