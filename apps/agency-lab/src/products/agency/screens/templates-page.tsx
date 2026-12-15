import * as React from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { TemplatesScreen, type SharedTemplate } from "@kasitek-labs/ui/screens/templates";

import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { formatDate } from "@/shared/lib/format";
import type { GrowthTemplate } from "@/shared/data/growth-data";

const LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "af", label: "Afrikaans" },
  { value: "zu", label: "Zulu" },
];

/**
 * Lab Templates adapter: marketing-store WhatsApp template fixtures
 * (create/duplicate/approve/delete simulated locally) mapped onto
 * the shared @kasitek-labs/ui TemplatesScreen — the same screen
 * production renders through the real WhatsApp template APIs.
 */
export function TemplatesPage({ campaignsHref = "/growth/campaigns" }: { campaignsHref?: string } = {}) {
  const navigate = useNavigate();
  const { templates, mutate } = useMarketingStore();
  const setTemplates = (change: (current: GrowthTemplate[]) => GrowthTemplate[]) =>
    mutate("Updated WhatsApp templates", (d) => {
      d.templates = change(d.templates);
    });

  const shared: SharedTemplate[] = templates.map((template) => ({
    id: template.id,
    name: template.name,
    body: template.body,
    category: template.category,
    status: template.status,
    language: template.language,
    languageLabel: LANGUAGE_OPTIONS.find((o) => o.value === template.language)?.label,
    usageCount: template.usageCount,
    updatedAtLabel: formatDate(template.updatedAt),
  }));

  return (
    <TemplatesScreen
      templates={shared}
      categoryOptions={[
        { value: "MARKETING", label: "Marketing" },
        { value: "UTILITY", label: "Utility" },
      ]}
      languageOptions={LANGUAGE_OPTIONS}
      showHeaderFooter={false}
      onNavigateItem={(href) => navigate(href)}
      onCreate={async ({ name, category, language, body }) => {
        const template: GrowthTemplate = {
          id: `template_${Date.now()}`,
          name: name.trim(),
          category: category as GrowthTemplate["category"],
          language,
          status: "PENDING",
          body: body.trim(),
          updatedAt: new Date().toISOString(),
          usageCount: 0,
        };
        if (!setTemplates((current) => [template, ...current])) {
          throw new Error("Template could not be saved in the demo.");
        }
        toast.success("Template submitted for review.");
      }}
      onDuplicate={async (item) => {
        const original = templates.find((t) => t.id === item.id);
        if (!original) return;
        const copy: GrowthTemplate = {
          ...original,
          id: `template_${Date.now()}`,
          name: `${original.name} copy`,
          status: "PENDING",
          updatedAt: new Date().toISOString(),
          usageCount: 0,
        };
        if (!setTemplates((current) => [copy, ...current])) return;
        toast.success("Template duplicated.");
      }}
      onApprove={async (item) => {
        if (
          !setTemplates((current) =>
            current.map((t) => (t.id === item.id ? { ...t, status: "APPROVED" as const } : t)),
          )
        ) {
          return;
        }
        toast.success("Template approved.");
      }}
      onDelete={async (item) => {
        if (!setTemplates((current) => current.filter((t) => t.id !== item.id))) return;
        toast.success("Template deleted.");
      }}
      onUseInCampaign={(item) => {
        navigate(campaignsHref + "?new=1&template=" + encodeURIComponent(item.id));
      }}
    />
  );
}
