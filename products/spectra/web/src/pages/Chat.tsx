import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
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
  const connectionParam = searchParams.get("connection");
  const agentParam = searchParams.get("agent");

  const selectedSubject = useMemo(
    () =>
      selectInitialChatSubject(subjects, {
        installation: installationParam,
        target: targetParam,
        profile: profileParam,
        revision: revisionParam,
        connection: connectionParam,
        agent: agentParam,
      }),
    [subjects, installationParam, targetParam, profileParam, revisionParam, connectionParam, agentParam],
  );

  const groups = useMemo<SubjectGroup[]>(() => {
    const connectedAgents = subjects.filter((subject) => subject.kind === "agent_server_agent");
    const installations = subjects.filter((subject) => subject.kind === "profile_installation");
    const profiles = subjects.filter((subject) => subject.kind === "profile");
    const targets = subjects.filter((subject) => subject.kind === "target");
    return [
      { id: "connected-agents", label: "Connected agents", subjects: connectedAgents },
      { id: "installations", label: "Installed profiles", subjects: installations },
      { id: "profiles", label: "Uninstalled profiles", subjects: profiles },
      { id: "targets", label: "Targets", subjects: targets },
    ].filter((group) => group.subjects.length > 0);
  }, [subjects]);

  const selectSubject = (subject: ChatSubject) => {
    setSearchParams(chatSubjectToQueryParams(subject), { replace: true });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Chat</h1>
        </div>
      </header>
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : subjects.length === 0 && !query.error ? (
        <EmptyState
          title="No agents ready for chat"
          actions={
            <>
              <Button asChild size="sm">
                <Link to={mode === "direct" ? "/direct/targets" : "/targets/new"}>Add target</Link>
              </Button>
              {mode === "managed" ? (
                <Button asChild variant="outline" size="sm">
                  <Link to="/connections">Connect server</Link>
                </Button>
              ) : null}
            </>
          }
        />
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
