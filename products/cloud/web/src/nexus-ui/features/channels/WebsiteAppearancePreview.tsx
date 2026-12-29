import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Loading, Notice } from "@kasitek-labs/ui/feedback";
import { useTransportEpoch } from "../../providerConnections";
import { buildPreviewDocument } from "./channelUtils";
import { fetchPreviewWidgetScript } from "./channelsApi";
import type { WebsiteAppearance } from "./types";

type PreviewScriptState =
  | { status: "loading" }
  | { status: "ready"; script: string }
  | { status: "error"; message: string };

export function WebsiteAppearancePreview({
  appearance,
  dimensionsLabel,
}: {
  appearance: Partial<WebsiteAppearance>;
  dimensionsLabel?: string;
}) {
  const epoch = useTransportEpoch();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PreviewScriptState>({ status: "loading" });
  const [ready, setReady] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let active = true;
    setReady(false);
    setState({ status: "loading" });
    void fetchPreviewWidgetScript()
      .then((script) => {
        if (active) setState({ status: "ready", script });
      })
      .catch((error) => {
        if (!active) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Could not load preview.",
        });
      });
    return () => {
      active = false;
    };
  }, [epoch, attempt]);

  const srcDoc = useMemo(
    () => (state.status === "ready" ? buildPreviewDocument(state.script) : ""),
    [state],
  );

  useEffect(() => {
    if (!ready || state.status !== "ready") return;
    const target = iframeRef.current?.contentWindow;
    if (!target) return;
    target.postMessage({ type: "agents-widget:preview", appearance }, "*");
  }, [appearance, ready, state.status]);

  return (
    <section className="channel-preview" aria-label="Live widget preview">
      <div className="row-between wrap" style={{ marginBottom: 8 }}>
        <span className="field-label">Preview</span>
        {dimensionsLabel ? (
          <span className="muted" style={{ fontSize: 11.5 }}>
            {dimensionsLabel}
          </span>
        ) : null}
      </div>
      {state.status === "loading" ? (
        <div className="channel-preview-frame channel-preview-state">
          <Loading label="Loading preview…" />
        </div>
      ) : state.status === "error" ? (
        <div className="channel-preview-frame channel-preview-state">
          <Notice tone="error">
            {state.message}
            <div style={{ marginTop: 8 }}>
              <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>
                Retry
              </Button>
            </div>
          </Notice>
        </div>
      ) : (
        <iframe
          ref={iframeRef}
          className="channel-preview-frame"
          title="Website widget preview"
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          onLoad={() => {
            iframeRef.current?.contentWindow?.postMessage(
              { type: "agents-widget:preview", appearance },
              "*",
            );
            setReady(true);
          }}
        />
      )}
    </section>
  );
}
