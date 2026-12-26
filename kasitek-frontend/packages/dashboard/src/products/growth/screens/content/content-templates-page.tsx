import * as React from "react";
import { Plus } from "@/shared/icons";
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
import { contentTemplates, type ContentTemplate } from "../../data/growth-data";
import { ContentNav } from "./content-nav";

export function ContentTemplatesPage() {
  const navigate = useNavigate();
  const [selected, setSelected] = React.useState<ContentTemplate | null>(null);

  return (
    <LabPageLayout>
      <LabPage
        title="Templates"
        description="Reusable starting points for content."
        actions={
          <Button onClick={() => toast.info("Content template creation is next.")}>
            <Plus className="size-4" />
            New template
          </Button>
        }
        toolbar={<ContentNav />}
      >
        <div className="lab-card-grid">
          {contentTemplates.map((template) => (
            <Button
              key={template.id}
              type="button"
              variant="ghost"
              className="lab-card block h-auto min-h-0 w-full whitespace-normal text-left font-normal text-foreground"
              onClick={() => setSelected(template)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{template.name}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {template.category} · {template.channels.join(", ")}
                  </p>
                </div>
                <LabPill>{template.channels.length} channels</LabPill>
              </div>
              <p className="mt-4 line-clamp-3 text-xs leading-5 text-muted-foreground">
                {template.content}
              </p>
              <div className="mt-4 border-t border-[var(--lab-line)] pt-3 text-[10px] text-muted-foreground">
                Updated {formatDate(template.updatedAt)}
              </div>
            </Button>
          ))}
        </div>
      </LabPage>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Content template"}
        description={selected ? `${selected.category} · ${selected.channels.join(", ")}` : undefined}
        footer={
          selected ? (
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setSelected(null);
                  navigate(`/growth/content?new=1&template=${selected.id}`);
                  toast.info("Template loaded into the composer.");
                }}
              >
                Use template
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <p className="text-sm leading-5 text-muted-foreground">{selected.description}</p>
            <div className="rounded-xl border bg-secondary/20 p-4 text-sm leading-6 text-foreground">
              {selected.content}
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Channels
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selected.channels.map((channel) => (
                  <LabPill key={channel}>{channel}</LabPill>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
