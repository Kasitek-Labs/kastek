"use client";

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import {
  getWorkspaceReportQueryKey,
  useCreateWorkspaceCampaignMetric,
  useGetWorkspaceReport,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@kasitek-labs/ui/dialog";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyPanel, PageHeader, PageSection, StatusBadge, WorkspacePage } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

const METRIC_FIELDS = [
  ["impressions", "Impressions"],
  ["reach", "Reach"],
  ["clicks", "Clicks"],
  ["leads", "Leads"],
  ["conversions", "Conversions"],
  ["spendMinor", "Spend (minor)"],
  ["revenueMinor", "Revenue (minor)"],
] as const;

function formatMetric(value: unknown) {
  if (typeof value === "number") return new Intl.NumberFormat().format(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export default function WorkspaceReportDetailScreen() {
  const params = useParams();
  const id = params.reportId ?? params.id ?? "";
  const workspaceHref = useWorkspaceHref();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceReport(id, { enabled: !!id });
  const createMetric = useCreateWorkspaceCampaignMetric();
  const [open, setOpen] = useState(false);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  async function addMetric() {
    setFormError("");
    if (!periodStart || !periodEnd) {
      setFormError("Choose a start and end date.");
      return;
    }
    const metrics: Record<string, number> = {};
    for (const [key] of METRIC_FIELDS) {
      const value = values[key]?.trim();
      if (value) metrics[key] = Number(value);
    }
    try {
      await createMetric.mutateAsync({ id, periodStart, periodEnd, metrics });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceReportQueryKey(id) });
      setOpen(false);
      setPeriodStart("");
      setPeriodEnd("");
      setValues({});
      toast({ title: "Metrics added" });
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Could not add metrics.");
    }
  }

  const latest = data?.metrics[0];

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.reports}>
      <Layout>
        <WorkspacePage>
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load the report."}
            </p>
          ) : null}
          {isLoading || !data ? (
            <div className="space-y-4">
              <Skeleton className="h-12 w-1/2" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <>
              <PageHeader
                title={data.campaign.name}
                description="Campaign results"
                back={
                  <Link to={workspaceHref("/reports")} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                    <ArrowLeft className="size-4" />
                    Reports
                  </Link>
                }
                action={
                  <div className="flex items-center gap-3">
                    <StatusBadge status={data.campaign.status} />
                    <Dialog open={open} onOpenChange={setOpen}>
                      <DialogTrigger asChild>
                        <Button type="button"><Plus className="mr-2 size-4" />Add metrics</Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Add reporting period</DialogTitle>
                          <DialogDescription>Record the numbers for a date range.</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4">
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div className="grid gap-2"><Label htmlFor="metric-start">Start</Label><Input id="metric-start" type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></div>
                            <div className="grid gap-2"><Label htmlFor="metric-end">End</Label><Input id="metric-end" type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></div>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {METRIC_FIELDS.map(([key, label]) => (
                              <div key={key} className="grid gap-2">
                                <Label htmlFor={`metric-${key}`}>{label}</Label>
                                <Input id={`metric-${key}`} type="number" min="0" value={values[key] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
                              </div>
                            ))}
                          </div>
                          {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
                          <div className="flex justify-end gap-3 border-t border-border pt-4">
                            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                            <Button type="button" onClick={() => void addMetric()} disabled={createMetric.isPending}>{createMetric.isPending ? "Saving..." : "Save period"}</Button>
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>
                }
              />

              {latest ? (
                <div className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
                  {METRIC_FIELDS.slice(0, 4).map(([key, label]) => (
                    <div key={key}>
                      <p className="text-sm text-muted-foreground">{label}</p>
                      <p className="mt-1 text-2xl font-semibold">
                        {latest.metrics[key] == null ? "—" : formatMetric(latest.metrics[key])}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {data.metrics.length ? (
                <>
                  <PageSection title="Performance">
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...data.metrics].reverse().map((metric) => ({
                          period: metric.periodEnd,
                          impressions: Number(metric.metrics.impressions ?? 0),
                          clicks: Number(metric.metrics.clicks ?? 0),
                          leads: Number(metric.metrics.leads ?? 0),
                        }))}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="period" fontSize={11} />
                          <YAxis fontSize={11} />
                          <Tooltip />
                          <Bar dataKey="impressions" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                          <Bar dataKey="clicks" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                          <Bar dataKey="leads" fill="var(--chart-3)" radius={[3, 3, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </PageSection>

                  <PageSection title="Reporting periods">
                    <div className="overflow-x-auto border-y border-border">
                      <table className="w-full min-w-[720px] text-sm">
                        <thead className="bg-muted/40 text-left">
                          <tr>
                            <th className="px-4 py-3 font-medium">Period</th>
                            <th className="px-4 py-3 font-medium">Source</th>
                            {METRIC_FIELDS.map(([key, label]) => <th key={key} className="px-4 py-3 font-medium">{label}</th>)}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {data.metrics.map((metric) => (
                            <tr key={metric.id}>
                              <td className="whitespace-nowrap px-4 py-3">{metric.periodStart} – {metric.periodEnd}</td>
                              <td className="px-4 py-3 capitalize">{metric.source}</td>
                              {METRIC_FIELDS.map(([key]) => <td key={key} className="px-4 py-3">{formatMetric(metric.metrics[key] ?? "—")}</td>)}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </PageSection>
                </>
              ) : (
                <EmptyPanel
                  title="No metrics yet"
                  description="Record the first reporting period."
                  action={<Button type="button" onClick={() => setOpen(true)}>Add metrics</Button>}
                />
              )}
            </>
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
