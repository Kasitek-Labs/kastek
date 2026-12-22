import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { fetchProductTelemetrySummary } from "@/lib/product-telemetry-api";

export async function GET(req: Request) {
  const admin = await getAdminSession();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawDays = Number(url.searchParams.get("days") ?? "30");
  const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, Math.floor(rawDays))) : 30;

  const result = await fetchProductTelemetrySummary(days);
  if (result.status === "unconfigured") {
    return NextResponse.json({ configured: false }, { status: 200 });
  }
  if (result.status === "error") {
    return NextResponse.json({ configured: true, error: result.message }, { status: 502 });
  }
  return NextResponse.json({ configured: true, summary: result.data }, { status: 200 });
}
