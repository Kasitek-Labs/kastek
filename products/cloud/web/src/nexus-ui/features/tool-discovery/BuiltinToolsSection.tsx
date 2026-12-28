import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent } from "@kasitek-labs/ui/card";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import type { BuiltinTool } from "./types";

interface BuiltinToolsSectionProps {
  builtins: BuiltinTool[];
  loading: boolean;
  error: string | null;
  source: "server" | "fallback" | "fixture";
  includeMetadata: boolean;
  canConfigureWebSearch: boolean;
  onReload: () => void;
  navigate: (path: string) => void;
}

function builtinStatus(tool: BuiltinTool): {
  tone: "success" | "warning" | "neutral";
  label: string;
  explanation: string | null;
} {
  if (tool.configured === false) {
    return {
      tone: "warning",
      label: "Setup required",
      explanation:
        tool.setupNote ||
        tool.prerequisites?.join(" ") ||
        "Prerequisites are not configured.",
    };
  }
  if (tool.configured === true) {
    return { tone: "success", label: "Available", explanation: null };
  }
  if (tool.requiresSetup === true) {
    return {
      tone: "warning",
      label: "Setup required",
      explanation:
        tool.setupNote ||
        tool.prerequisites?.join(" ") ||
        "Prerequisites are not configured.",
    };
  }
  return {
    tone: "neutral",
    label: "Availability unknown",
    explanation: "The server did not report availability.",
  };
}

export function BuiltinToolsSection({
  builtins,
  loading,
  error,
  source,
  includeMetadata,
  canConfigureWebSearch,
  onReload,
  navigate,
}: BuiltinToolsSectionProps) {
  return (
    <section className="tool-catalogue-section" aria-label="Built-in tools">
      <div className="tool-catalogue-section-head">
        <h2 className="card-title">
          Built-in tools
          {builtins.length > 0 ? <span className="faint"> {builtins.length}</span> : null}
        </h2>
        {error ? (
          <Button type="button" size="sm" variant="ghost" onClick={onReload}>
            <Icon name="RefreshCw" size={12} /> Retry
          </Button>
        ) : null}
      </div>

      {error ? (
        <Notice tone="warning" role="alert">
          {source === "fallback"
            ? `Built-in availability could not be loaded: ${error}`
            : error}
        </Notice>
      ) : null}

      {loading && builtins.length === 0 ? (
        <Card>
          <CardContent>
            <Loading label="Loading built-in tools…" />
          </CardContent>
        </Card>
      ) : (
        <div className="tool-catalogue-grid">
          {builtins.map((tool) => {
            const status = builtinStatus(tool);
            const webSetup = tool.id === "web_search" || tool.id === "web_fetch";
            const explanation =
              status.explanation ||
              (includeMetadata && tool.requiresSetup && tool.prerequisites?.length
                ? tool.prerequisites.join(" ")
                : null);
            return (
              <div key={tool.id} className="tool-discovery-builtin-card">
                <span className="tool-catalogue-icon" aria-hidden="true">
                  <Icon name="Wrench" size={18} />
                </span>
                <div className="tool-catalogue-main">
                  <div className="tool-catalogue-name">
                    <span>{tool.label}</span>
                    <StatusPill
                      status={`builtin-${tool.id}`}
                      tone={status.tone}
                      label={status.label}
                    />
                  </div>
                  {tool.description ? (
                    <span className="tool-catalogue-desc">{tool.description}</span>
                  ) : null}
                  {explanation ? (
                    <span className="cell-sub">{explanation}</span>
                  ) : null}
                  {webSetup && status.tone === "warning" && canConfigureWebSearch ? (
                    <div style={{ marginTop: 4 }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => navigate("/providers")}
                      >
                        Configure web search
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
