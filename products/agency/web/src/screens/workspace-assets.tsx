"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2, Upload } from "lucide-react";
import {
  getWorkspaceAssetsQueryKey,
  useDeleteWorkspaceAsset,
  useListWorkspaceAssets,
  useListWorkspaceCampaigns,
  useUploadWorkspaceAsset,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Button } from "@kasitek-labs/ui/button";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { AssetThumbnail, EmptyPanel, formatDateTime, PageHeader } from "@/components/engagement-ui";
export default function WorkspaceAssetsScreen() {
  const queryClient = useQueryClient();
  const { data: campaigns } = useListWorkspaceCampaigns();
  const [campaignId, setCampaignId] = useState("");
  const { data: assets, isLoading, error } = useListWorkspaceAssets({ campaignId: campaignId || undefined });
  const uploadAsset = useUploadWorkspaceAsset();
  const deleteAsset = useDeleteWorkspaceAsset();
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    try {
      await uploadAsset.mutateAsync({ file, campaignId: campaignId || undefined });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceAssetsQueryKey() });
      if (inputRef.current) inputRef.current.value = "";
      toast({ title: "Asset uploaded" });
    } catch (reason) {
      toast({ title: "Could not upload asset", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  async function remove(id: string) {
    try {
      await deleteAsset.mutateAsync(id);
      await queryClient.invalidateQueries({ queryKey: getWorkspaceAssetsQueryKey() });
      toast({ title: "Asset removed" });
    } catch (reason) {
      toast({ title: "Could not remove asset", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.work}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Assets"
            description="Images, documents and source files for the work."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Filter assets by campaign" value={campaignId} onChange={(event) => setCampaignId(event.target.value)} className="h-10 max-w-56 rounded-md border border-input bg-card px-3 text-sm">
                  <option value="">All campaigns</option>
                  {campaigns?.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
                </select>
                <input ref={inputRef} type="file" className="sr-only" id="asset-file" onChange={(event) => void upload(event.target.files?.[0])} />
                <Button asChild type="button" disabled={uploadAsset.isPending}>
                  <label htmlFor="asset-file" className="cursor-pointer">
                    <Upload className="mr-2 size-4" />
                    {uploadAsset.isPending ? "Uploading..." : "Upload asset"}
                  </label>
                </Button>
              </div>
            }
          />
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load assets."}
            </p>
          ) : null}
          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : assets?.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {assets.map((asset) => (
                <div key={asset.id} className="overflow-hidden rounded-lg border border-border bg-card">
                  {asset.kind === "image" ? (
                    <AssetThumbnail url={asset.url} filename={asset.filename} />
                  ) : (
                    <div className="grid h-40 place-items-center bg-muted/40 text-sm text-muted-foreground">{asset.kind === "document" ? "Document" : "File"}</div>
                  )}
                  <div className="space-y-2 p-3">
                    <p className="truncate text-sm font-medium" title={asset.filename}>{asset.filename}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{Math.max(1, Math.round(asset.byteSize / 1024))} KB · {formatDateTime(asset.createdAt)}</span>
                      <Button type="button" variant="ghost" size="sm" className="h-8 text-destructive hover:text-destructive" onClick={() => void remove(asset.id)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyPanel title="No assets yet" description="Upload the first image or document." action={<Button asChild><label htmlFor="asset-file" className="cursor-pointer">Upload asset</label></Button>} />
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
