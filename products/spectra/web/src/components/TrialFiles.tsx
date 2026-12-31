import { useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { managedApi, managedDownloadBlob, saveBlob } from "../lib/managed";
import type { Trial, TrialTrajectoryResponse } from "../lib/types";
import { useQuery } from "../lib/useQuery";
import { ErrorBanner, Loading } from "./ui";

interface FileEntry {
  id: string;
  name: string;
  data?: object;
  path?: string;
}

const previewLimit = 512 * 1024;

async function readFile(file: FileEntry, signal: AbortSignal) {
  const { blob, name } = file.path
    ? await managedDownloadBlob(file.path, file.name, signal)
    : { blob: new Blob([JSON.stringify(file.data, null, 2)], { type: "application/json" }), name: file.name };
  const truncated = blob.size > previewLimit;
  let text = await blob.slice(0, previewLimit).text();
  const binary = text.includes("\0") || /^(image|audio|video)\/|^application\/(pdf|zip)/.test(blob.type);
  const lines = /\.jsonl$/i.test(name) || blob.type.includes("ndjson");
  const json = lines || /\.json$/i.test(name) || blob.type.startsWith("application/json");
  if (!binary && !truncated && json) {
    try {
      text = lines
        ? text.trim().split(/\r?\n/).map((line) => JSON.stringify(JSON.parse(line), null, 2)).join("\n\n")
        : JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // Preserve malformed JSON for inspection.
    }
  }
  return { blob, name, text, truncated, binary, json };
}

function FilePreview({ file, revision }: { file: FileEntry; revision: string }) {
  const query = useQuery([file.id, revision], (signal) => readFile(file, signal));
  const preview = query.data;
  return (
    <section className="trial-file-preview" aria-label="File preview">
      <header>
        <strong>{file.name}</strong>
        <Button size="sm" variant="outline" disabled={!preview} onClick={() => preview && saveBlob(preview.blob, preview.name)}>
          Download
        </Button>
      </header>
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {preview ? (
        preview.binary ? <p>Download this file to view it.</p> : !preview.text ? <p>Empty file</p> : (
          <>
            {preview.truncated && <p>Showing the first 512 KB. Download for the full file.</p>}
            <div className="trial-file-code" tabIndex={0}>
              <CodeBlock code={preview.text} language={preview.json ? "json" : "text"} highlight={preview.text.length < 64000} copyable={!preview.truncated} />
            </div>
          </>
        )
      ) : query.loading ? <Loading label="Loading file…" /> : null}
    </section>
  );
}

export function TrialFiles({ workspaceId, trial, trajectory }: {
  workspaceId: string;
  trial: Trial;
  trajectory: TrialTrajectoryResponse | null;
}) {
  const [selection, setSelection] = useState("trial");
  const artifacts = useQuery(["trial-files", workspaceId, trial.runId, trial.status],
    (signal) => managedApi.artifacts(workspaceId, trial.runId, signal));
  const root = `/api/workspaces/${workspaceId}`;
  const job = `${root}/runs/${encodeURIComponent(trial.runId)}`;
  const task: FileEntry[] = [{ id: "trial", name: "trial.json", data: trial }];
  if (trajectory) task.push({ id: "trajectory", name: "trajectory.json", data: trajectory });
  for (const [kind, format] of [["trajectories", "atif-v2"], ["events", "atif-v2-events"]]) {
    if (trajectory?.available && trajectory.atifV2?.documents?.some((doc) => doc.format === kind)) {
      task.push({ id: format, name: `${kind}.jsonl`, path: `${job}/trials/${encodeURIComponent(trial.id)}/trajectory?format=${format}` });
    }
  }
  const files: FileEntry[] = (artifacts.data?.artifacts ?? []).map((artifact) => ({
    id: artifact.id, name: artifact.name, path: `${root}/artifacts/${encodeURIComponent(artifact.id)}/download`,
  })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const groups = [
    { title: "Task", entries: task },
    { title: "Job", entries: [{ id: "evidence", name: "evidence.json", path: `${job}/evidence` }] },
    { title: "Artifacts", entries: files },
  ];
  const active = groups.flatMap((group) => group.entries).find((file) => file.id === selection) ?? task[0]!;
  return (
    <div className="trial-files">
      <nav aria-label="Task and job files">
        {groups.map(({ title, entries }) => entries.length > 0 && (
          <div key={title}>
            <h3>{title}</h3>
            {entries.map((file) => (
              <Button key={file.id} variant="ghost" size="sm" aria-current={active.id === file.id ? "true" : undefined}
                onClick={() => setSelection(file.id)}>{file.name}</Button>
            ))}
          </div>
        ))}
        {artifacts.loading && <Loading label="Loading artifacts…" />}
        <ErrorBanner error={artifacts.error} onRetry={artifacts.reload} />
      </nav>
      <FilePreview key={active.id} file={active} revision={trial.status} />
    </div>
  );
}
