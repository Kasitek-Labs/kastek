import { apiUrl } from "@/lib/server-api";
import { useRevalidator, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  TEMPLATE_CATEGORY_OPTIONS,
  TEMPLATE_LIBRARY,
  categoryLabel,
  type TemplateCategoryValue,
} from "@/lib/whatsapp/template-library";
import { TemplatesScreen, type SharedTemplate } from "@kasitek-labs/ui/screens/templates";
import "@kasitek-labs/ui/page.css";

export type TemplateView = {
  id: string;
  templateName: string;
  language: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  status: "APPROVED" | "PENDING" | "REJECTED" | "DISABLED";
  variablesCount: number;
  header: string | null;
  body: string | null;
  footer: string | null;
  buttons: unknown;
  lastSynced: string | null;
  connectionLabel: string;
  connectionId?: string;
};

type ConnectionView = {
  id: string;
  phoneDisplayNumber: string | null;
  phoneNumberId: string;
};

const LANGUAGE_OPTIONS = [
  { value: "en_US", label: "English (US)" },
  { value: "en_GB", label: "English (UK)" },
  { value: "af", label: "Afrikaans" },
  { value: "zu", label: "Zulu" },
  { value: "xh", label: "Xhosa" },
];

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : date.toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Production WhatsApp templates adapter (Plan 03 C9): real template
 * APIs (submit for Meta approval, sync from provider) stay here with
 * server-side enforcement; library chrome, preview, and create dialog
 * come from the shared @kasitek-labs/ui TemplatesScreen.
 */
export default function WhatsappTemplateManager({ templates, connections, initialLibraryItemId, forceCreateForm = false, initialStatus = "all", templatesError, connectionsError }: {
  templates: TemplateView[]; connections: ConnectionView[]; initialLibraryItemId?: string; forceCreateForm?: boolean;
  initialStatus?: string; templatesError?: string | null; connectionsError?: string | null;
}) {
  const revalidator = useRevalidator();
  const [, setSearchParams] = useSearchParams();

  const starter = initialLibraryItemId ? TEMPLATE_LIBRARY.find((item) => item.id === initialLibraryItemId) : undefined;

  const shared: SharedTemplate[] = templates.map((template) => ({
    id: template.id,
    name: template.templateName,
    body: template.body || "",
    header: template.header,
    footer: template.footer,
    category: template.category,
    categoryLabel: categoryLabel(template.category),
    status: template.status,
    language: template.language,
    languageLabel: LANGUAGE_OPTIONS.find((option) => option.value === template.language)?.label,
    accountLabel: template.connectionLabel,
    accountId: template.connectionId,
    variablesCount: template.variablesCount,
    lastSyncedLabel: formatDate(template.lastSynced),
    buttons: template.buttons,
  }));

  return (
    <TemplatesScreen
      templates={shared}
      connections={connections.map((connection) => ({
        id: connection.id,
        label: connection.phoneDisplayNumber || connection.phoneNumberId,
      }))}
      categoryOptions={TEMPLATE_CATEGORY_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
        description: option.description,
      }))}
      languageOptions={LANGUAGE_OPTIONS}
      initialStatus={initialStatus}
      onStatusChange={(next) => {
        setSearchParams((previous) => {
          const params = new URLSearchParams(previous);
          if (next === "all") params.delete("status");
          else params.set("status", next);
          return params;
        }, { replace: true });
      }}
      initialValues={
        starter
          ? {
              name: starter.title.toLowerCase().replace(/[^a-z0-9_]+/g, "_"),
              category: starter.category,
              header: starter.header || "",
              body: starter.body,
              footer: starter.footer || "",
            }
          : undefined
      }
      defaultCreateOpen={forceCreateForm || Boolean(starter)}
      onCreateOpenChange={(open) => {
        if (!open) {
          setSearchParams((previous) => {
            const params = new URLSearchParams(previous);
            params.delete("create");
            params.delete("starter");
            return params;
          }, { replace: true });
        }
      }}
      onCreate={async ({ name, category, language, header, body, footer, connectionId }) => {
        const res = await fetch(apiUrl("/api/whatsapp/templates"), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            connectionId,
            templateName: name,
            language,
            category: category as TemplateCategoryValue,
            header: header || undefined,
            body,
            footer: footer || undefined,
          }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || "Template submission failed");
        toast.success(payload.status === "APPROVED" ? "Template approved" : "Template submitted");
        void revalidator.revalidate();
      }}
      onSyncTemplates={async (connectionId) => {
        const res = await fetch(apiUrl(`/api/whatsapp/connections/${connectionId}/templates/sync`), {
          method: "POST",
          credentials: "include",
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || "Template sync failed");
        toast.success("Templates synced", typeof payload.synced === "number" ? { description: `${payload.synced} templates updated` } : undefined);
        void revalidator.revalidate();
      }}
      templatesError={templatesError}
      connectionsError={connectionsError}
      onRetry={() => void revalidator.revalidate()}
      emptyAction={
        !connections.length && !connectionsError ? (
          <Button variant="outline" asChild>
            <a href="/connections">Connect WhatsApp</a>
          </Button>
        ) : undefined
      }
    />
  );
}
