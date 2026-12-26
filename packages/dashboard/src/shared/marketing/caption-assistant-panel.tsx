import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { toast } from "sonner";
import { captionAssistApi } from "../api";
import {
  captionCharacterCount,
  captionContextSummary,
  generateLocalCaptionDrafts,
  type CaptionAssistDraft,
  type CaptionAssistRequest,
} from "./caption-assistant";
import "./social.css";

type AssistantMode = "base" | "tailor";

type Props = {
  mode: AssistantMode;
  request: CaptionAssistRequest;
  remote: boolean;
  onClose: () => void;
  onApplyBase: (caption: string) => void;
  onApplyTailored: (items: Array<{ accountId: string; caption: string }>) => void;
};

type RecordingState = "idle" | "recording" | "transcribing";

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Could not generate a caption. Try again.";
}

function appendDirection(current: string, transcript: string): string {
  const next = transcript.trim();
  if (!next) return current;
  return current.trim() ? `${current.trim()} ${next}` : next;
}

export function CaptionAssistantPanel({
  mode,
  request,
  remote,
  onClose,
  onApplyBase,
  onApplyTailored,
}: Props) {
  const [direction, setDirection] = React.useState("");
  const [drafts, setDrafts] = React.useState<CaptionAssistDraft[]>([]);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [attempt, setAttempt] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [recordingState, setRecordingState] = React.useState<RecordingState>("idle");
  const [recordingSeconds, setRecordingSeconds] = React.useState(0);
  const [voiceError, setVoiceError] = React.useState("");
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const directionRef = React.useRef<HTMLTextAreaElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  const accounts = request.accounts ?? [];
  const hasContext = Boolean(
    direction.trim() || request.baseCaption?.trim() || request.media?.length || accounts.length,
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && recordingState === "idle") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      recorderRef.current?.stop();
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [busy, onClose, recordingState]);

  function updateDraft(accountId: string | undefined, caption: string) {
    setDrafts((current) =>
      current.map((draft) =>
        (draft.accountId ?? "") === (accountId ?? "") ? { ...draft, caption } : draft,
      ),
    );
  }

  async function generate(targetAccountId?: string) {
    const target = targetAccountId ?? request.targetAccountId;
    const key = target ? `account:${target}` : "all";
    setBusy(key);
    setError("");
    try {
      const nextRequest: CaptionAssistRequest = {
        ...request,
        mode,
        direction: direction.trim() || undefined,
        attempt,
        targetAccountId: target,
      };
      const generated = remote
        ? ((await captionAssistApi.generate(nextRequest)).captions ?? [])
        : generateLocalCaptionDrafts(nextRequest);
      if (!generated.length) throw new Error("The caption assistant returned no captions.");
      if (target) {
        setDrafts((current) => {
          const remaining = current.filter((draft) => draft.accountId !== target);
          return [...remaining, ...generated];
        });
        setSelected((current) => ({ ...current, [target]: true }));
      } else {
        setDrafts(generated);
        setSelected(
          Object.fromEntries(
            generated.map((draft) => [
              draft.accountId ?? "base",
              !accounts.find((account) => account.accountId === draft.accountId)?.hasCustomCaption,
            ]),
          ),
        );
      }
      setAttempt((value) => value + 1);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  function stopRecording() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    recorderRef.current?.stop();
  }

  async function startRecording() {
    setVoiceError("");
    if (recordingState !== "idle") {
      stopRecording();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Voice direction is not available in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const audio = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        chunksRef.current = [];
        recorderRef.current = null;
        setRecordingState("transcribing");
        try {
          if (!remote) {
            setVoiceError("Voice direction needs the live caption assistant.");
            return;
          }
          const result = await captionAssistApi.transcribe(audio);
          const transcript = result.transcript?.trim();
          if (!transcript) throw new Error("No speech was detected. Try again or type the direction.");
          setDirection((current) => appendDirection(current, transcript));
          directionRef.current?.focus();
        } catch (caught) {
          setVoiceError(errorMessage(caught));
        } finally {
          setRecordingState("idle");
          setRecordingSeconds(0);
        }
      };
      setRecordingState("recording");
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(
        () => setRecordingSeconds((value) => value + 1),
        1000,
      );
      recorder.start();
      return;
    } catch (caught) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRecordingState("idle");
      setRecordingSeconds(0);
      setVoiceError(
        caught instanceof DOMException && caught.name === "NotAllowedError"
          ? "Microphone permission was denied. Type the direction instead."
          : "Could not start recording. Type the direction instead.",
      );
    }
  }

  function applyBase() {
    const caption = drafts[0]?.caption.trim();
    if (!caption) return;
    onApplyBase(caption);
  }

  function applyTailored(onlyAccountId?: string) {
    const items = drafts
      .filter((draft) => draft.accountId)
      .filter((draft) => (onlyAccountId ? draft.accountId === onlyAccountId : selected[draft.accountId!]))
      .map((draft) => ({ accountId: draft.accountId!, caption: draft.caption.trim() }))
      .filter((item) => item.caption);
    if (!items.length) {
      toast.error("Select at least one account.");
      return;
    }
    onApplyTailored(items);
  }

  function applySingle(draft: CaptionAssistDraft) {
    if (!draft.accountId || !draft.caption.trim()) return;
    onApplyTailored([{ accountId: draft.accountId, caption: draft.caption.trim() }]);
  }

  return (
    <div
      ref={panelRef}
      className="cs-ai-panel"
      role="region"
      aria-label={mode === "tailor" ? "Tailor captions" : "AI caption assistant"}
    >
      <div className="cs-ai-head">
        <div>
          <h3>{mode === "tailor" ? "Tailor per platform" : "AI caption assistant"}</h3>
          <p className="cs-ai-context">{captionContextSummary(request)}</p>
        </div>
        <Button
          type="button"
          variant="link"
          className="cs-link-btn h-auto whitespace-normal"
          onClick={onClose}
          aria-label="Close caption assistant"
        >
          Close
        </Button>
      </div>

      <div className="cs-field">
        <Label htmlFor="cs-ai-direction">Direction</Label>
        <Textarea
          ref={directionRef}
          id="cs-ai-direction"
          className="cs-textarea"
          rows={3}
          value={direction}
          placeholder="Tell AI what you want this caption to say, or how it should feel."
          onChange={(event) => {
            setDirection(event.target.value);
            setVoiceError("");
          }}
        />
        <div className="cs-ai-direction-row">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cs-btn cs-btn-sm h-auto whitespace-normal"
            onClick={() => void startRecording()}
            disabled={recordingState === "transcribing" || busy !== null}
            aria-pressed={recordingState === "recording"}
          >
            {recordingState === "recording"
              ? `Stop recording · ${recordingSeconds}s`
              : recordingState === "transcribing"
                ? "Transcribing…"
                : "Record direction"}
          </Button>
          <span className="cs-hint">Optional. The current caption and attached media are used as context.</span>
        </div>
        {voiceError ? (
          <p className="cs-ai-error" role="alert">
            {voiceError}
          </p>
        ) : null}
      </div>

      <div className="cs-ai-generate-row">
        <Button
          type="button"
          variant="default"
          className="cs-btn cs-btn-primary h-auto whitespace-normal"
          disabled={busy !== null || !hasContext || recordingState !== "idle"}
          onClick={() => void generate()}
        >
          {busy === "all"
            ? "Generating…"
            : mode === "tailor"
              ? "Generate tailored captions"
              : "Generate caption"}
        </Button>
        {!hasContext ? <span className="cs-hint">Add media, a caption or a direction first.</span> : null}
      </div>

      {error ? (
        <div className="cs-alert cs-alert-error" role="alert">
          {error}
          <Button
            type="button"
            variant="link"
            className="cs-link-btn h-auto whitespace-normal"
            onClick={() => void generate()}
            disabled={busy !== null}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {drafts.length ? (
        <div className="cs-ai-results" role="status" aria-live="polite">
          {drafts.map((draft, index) => {
            const key = draft.accountId ?? "base";
            const account = accounts.find((entry) => entry.accountId === draft.accountId);
            const count = captionCharacterCount(draft.caption);
            const over = draft.limit != null && count > draft.limit;
            return (
              <section className="cs-ai-result" key={key}>
                <div className="cs-ai-result-head">
                  {draft.accountId ? (
                    <Label className="cs-ai-select">
                      <Checkbox
                        checked={Boolean(selected[key])}
                        onCheckedChange={(checked) =>
                          setSelected((current) => ({ ...current, [key]: checked === true }))
                        }
                        aria-label={`Apply tailored caption to ${draft.handle ?? draft.platform}`}
                      />
                      <span>{draft.handle ?? draft.platform}</span>
                    </Label>
                  ) : (
                    <span>Shared caption</span>
                  )}
                  <span className="cs-ai-meta">
                    {draft.platform ? `${draft.platform} · ${draft.format ?? "Feed"}` : ""}
                    {draft.limit != null ? ` · ${count}/${draft.limit}` : ""}
                  </span>
                </div>
                {account?.hasCustomCaption ? (
                  <p className="cs-hint">Already customised. Apply only if you want to replace it.</p>
                ) : null}
                <Textarea
                  className="cs-textarea"
                  rows={4}
                  aria-label={
                    draft.accountId
                      ? `Tailored caption for ${draft.handle ?? draft.platform}`
                      : "Generated caption"
                  }
                  value={draft.caption}
                  onChange={(event) => updateDraft(draft.accountId, event.target.value)}
                />
                <div className="cs-ai-result-actions">
                  {over ? <span className="cs-ai-error">Over the {draft.limit} character limit.</span> : null}
                  <Button
                    type="button"
                    variant="link"
                    className="cs-link-btn h-auto whitespace-normal"
                    disabled={busy !== null}
                    onClick={() => void generate(draft.accountId)}
                  >
                    Regenerate
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="cs-btn cs-btn-sm h-auto whitespace-normal"
                    onClick={() =>
                      mode === "tailor" && draft.accountId ? applySingle(draft) : applyBase()
                    }
                    disabled={over || busy !== null}
                  >
                    Apply
                  </Button>
                </div>
              </section>
            );
          })}
          {mode === "tailor" ? (
            <Button
              type="button"
              variant="default"
              className="cs-btn cs-btn-primary h-auto whitespace-normal"
              onClick={() => applyTailored()}
              disabled={busy !== null}
            >
              Apply selected
            </Button>
          ) : (
            <Button
              type="button"
              variant="default"
              className="cs-btn cs-btn-primary h-auto whitespace-normal"
              onClick={applyBase}
            >
              Use caption
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
