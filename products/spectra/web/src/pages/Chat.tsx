import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  chatSubjectToQueryParams,
  directListChatSubjects,
  runtimeKindLabel,
  selectInitialChatSubject,
  spectraChatApi,
  type ChatSubject,
} from "../lib/chat";
import { directApi } from "../lib/direct";
import { useQuery } from "../lib/useQuery";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { SpectraChatPanel } from "../components/SpectraChatPanel";
import { EmptyState, ErrorBanner, Loading, StatusPill } from "../components/ui";
import { PageIntro } from "../components/workflow";

interface SubjectGroup {
  id: string;
  label: string;
  subjects: ChatSubject[];
}

export function ChatPage() {
  const { client, mode, sourceKey, epoch, canRun } = useWorkflow();
  const { activeWorkspace, activeDirect, activeDirectToken } = useSpectra();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspaceId = activeWorkspace?.id ?? null;

  const query = useQuery<ChatSubject[]>(
    ["chat-subjects", sourceKey, epoch, mode],
    (signal) => {
      if (mode === "managed") {
        if (!workspaceId) return Promise.resolve([]);
        return spectraChatApi.listChatSubjects(workspaceId, signal);
      }
      return directListChatSubjects(client, signal, {
        checkChatCapability:
          activeDirect && activeDirectToken
            ? async (probeSignal) => {
                const result = await directApi.capabilities(activeDirect, activeDirectToken, { signal: probeSignal });
                return Array.isArray(result.capabilities) && result.capabilities.some((cap) => cap === "chat" || cap === "chat.interactive");
              }
            : undefined,
      });
    },
    mode === "direct" || Boolean(workspaceId),
  );

  const subjects = query.data ?? [];

  const installationParam = searchParams.get("installation");
  const targetParam = searchParams.get("target");
  const profileParam = searchParams.get("profile");
  const revisionParam = searchParams.get("revision");

  const selectedSubject = useMemo(
    () =>
      selectInitialChatSubject(subjects, {
        installation: installationParam,
        target: targetParam,
        profile: profileParam,
        revision: revisionParam,
      }),
    [subjects, installationParam, targetParam, profileParam, revisionParam],
  );

  const groups = useMemo<SubjectGroup[]>(() => {
    const installations = subjects.filter((subject) => subject.kind === "profile_installation");
    const profiles = subjects.filter((subject) => subject.kind === "profile");
    const targets = subjects.filter((subject) => subject.kind === "target");
    return [
      { id: "installations", label: "Active Profile Installations", subjects: installations },
      { id: "profiles", label: "Profiles (Not Installed)", subjects: profiles },
      { id: "targets", label: "Evaluation Targets", subjects: targets },
    ].filter((group) => group.subjects.length > 0);
  }, [subjects]);

  const selectSubject = (subject: ChatSubject) => {
    setSearchParams(chatSubjectToQueryParams(subject), { replace: true });
  };

  return (
    <div className="page">
      <PageIntro eyebrow="Interactive evaluation" title="Chat">
        {mode === "direct"
          ? "Inspect profiles and targets on your self-hosted Direct server. Live interactive chat requires server chat routes."
          : "Chat directly with installed agent profiles or supported evaluation targets with live activity and optional execution trace inspection."}
      </PageIntro>
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading label="Loading chat subjects…" />
      ) : subjects.length === 0 && !query.error ? (
        <EmptyState title="No chat subjects available">
          Install an agent profile on a connected server or configure a target before starting a chat session.
        </EmptyState>
      ) : (
        <div className="spectra-chat-shell">
          <aside className="spectra-chat-sidebar" aria-label="Chat subjects">
            {groups.map((group) => (
              <div key={group.id} className="stack" style={{ gap: 6 }}>
                <strong className="small muted">{group.label}</strong>
                {group.subjects.map((subject) => {
                  const selected = selectedSubject?.key === subject.key;
                  return (
                    <button
                      key={subject.key}
                      type="button"
                      className="spectra-chat-subject"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => selectSubject(subject)}
                    >
                      <span className="stack" style={{ gap: 2, minWidth: 0, textAlign: "left" }}>
                        <strong>{subject.label}</strong>
                        {subject.subtitle ? <span className="small muted">{subject.subtitle}</span> : null}
                      </span>
                      <span className="chip-row" style={{ margin: 0, flexShrink: 0 }}>
                        <span className={`kind-badge kind-${subject.runtimeKind}`}>
                          {runtimeKindLabel(subject.runtimeKind)}
                        </span>
                        {!subject.supported ? <StatusPill status="read_only" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </aside>
          <section className="spectra-chat-stage">
            <SpectraChatPanel
              subject={selectedSubject}
              mode={mode}
              sourceKey={sourceKey}
              epoch={epoch}
              workspaceId={workspaceId}
              canRun={canRun}
            />
          </section>
        </div>
      )}
    </div>
  );
}
