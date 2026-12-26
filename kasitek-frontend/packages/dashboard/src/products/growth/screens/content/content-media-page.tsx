import * as React from "react";
import { ImageIcon, Upload, Video } from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
} from "@/shared/components/lab-page";
import { formatDate } from "@/shared/lib/format";
import { contentMedia, type ContentMedia } from "../../data/growth-data";
import { ContentNav } from "./content-nav";

export function ContentMediaPage() {
  const navigate = useNavigate();
  const [selected, setSelected] = React.useState<ContentMedia | null>(null);

  return (
    <LabPageLayout>
      <LabPage
        title="Media"
        description={`${contentMedia.length} assets available to posts and campaigns.`}
        actions={
          <Button onClick={() => toast.info("Upload is next in the lab.")}>
            <Upload className="size-4" />
            Upload media
          </Button>
        }
        toolbar={<ContentNav />}
      >
        <div className="lab-media-grid">
          {contentMedia.map((asset) => (
            <Button
              key={asset.id}
              type="button"
              variant="ghost"
              className="lab-media-card block h-auto min-h-0 w-full whitespace-normal font-normal text-foreground"
              onClick={() => setSelected(asset)}
            >
              <span className="lab-media-preview" style={{ background: asset.tone }}>
                {asset.kind === "video" ? (
                  <Video className="size-6 text-white/80" />
                ) : (
                  <ImageIcon className="size-6 text-white/80" />
                )}
              </span>
              <span className="mt-3 block truncate text-xs font-medium">{asset.name}</span>
              <span className="mt-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span>
                  {asset.kind === "video" ? "Video" : "Image"} · {asset.size}
                </span>
                <span>{asset.dimensions}</span>
              </span>
            </Button>
          ))}
        </div>
      </LabPage>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Media"}
        description={selected ? `${selected.kind === "video" ? "Video" : "Image"} · ${selected.dimensions}` : undefined}
        footer={
          selected ? (
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setSelected(null);
                  navigate("/growth/content?new=1");
                  toast.info("Opening the post composer.");
                }}
              >
                Use in post
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div
              className="flex aspect-[4/3] items-center justify-center rounded-xl"
              style={{ background: selected.tone }}
            >
              {selected.kind === "video" ? (
                <Video className="size-10 text-white/80" />
              ) : (
                <ImageIcon className="size-10 text-white/80" />
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Type
                </p>
                <div className="mt-1">
                  <LabPill>{selected.kind === "video" ? "Video" : "Image"}</LabPill>
                </div>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Size
                </p>
                <p className="mt-1 text-sm">{selected.size}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Dimensions
                </p>
                <p className="mt-1 text-sm">{selected.dimensions}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Added
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDate(selected.addedAt)}</p>
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
