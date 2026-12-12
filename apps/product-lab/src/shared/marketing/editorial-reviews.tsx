import { useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { useMarketingStore } from "./marketing-store";
import { reviewKey, revision, submissionError, type ReviewPolicy } from "./editorial";
import { Preview } from "./shared-composer";
import type { MarketingDeliverable as Item } from "./marketing-types";
import { STATUS_META } from "./marketing-fixtures";
import { dayAt, type LabState } from "./lab-state";

function issue(s: LabState, item: Item) {
  if (item.status !== "needs_review") return "Submit a revision first.";
  const c = s.campaigns.find((c) => c.id === item.campaignId);
  if (item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, c))
    return "Brief or content changed. Resubmit for review.";
  return submissionError(item, s.templates);
}
function canReview(s: LabState) {
  return s.library.policy === "client"
    ? s.actor === "client"
    : s.actor === "owner" || s.actor === "reviewer";
}
export function reviewContent(s: LabState, items: Item[], reason = "") {
  if (!canReview(s)) throw Error("Review permission required.");
  for (const expected of items) {
    const item = s.deliverables.find((i) => i.id === expected.id);
    if (!item || item.version !== expected.version || item.status !== "needs_review")
      throw Error("Review changed. Refresh the selection.");
    const blocked = issue(s, item);
    if (!reason && blocked) throw Error(blocked);
    const e = (item.editorial ??= {});
    e.reviewKey = reviewKey(
      item,
      s.campaigns.find((c) => c.id === item.campaignId),
    );
    item.status = reason ? "changes_requested" : "approved";
    (e.decisions ??= []).push({
      version: item.version,
      actor: s.actor,
      at: new Date(s.now).toISOString(),
      reason,
      result: STATUS_META[item.status].label,
    });
  }
}
export function History({ item }: { item: Item }) {
  const versions = item.editorial?.history ?? [];
  const latest = revision(item);
  return (
    <div className="space-y-3 text-xs [overflow-wrap:anywhere]">
      {item.editorial?.decisions?.map((d, i) => (
        <div key={i} className="rounded-lg border p-3">
          <strong>
            v{d.version} · {d.result} · {d.actor}
          </strong>{" "}
          · {new Date(d.at).toLocaleString()}
          <p>{d.reason}</p>
        </div>
      ))}
      {versions
        .slice()
        .reverse()
        .map((v) => (
          <details key={v.version}>
            <summary className="cursor-pointer font-medium">
              Compare v{v.version} with v{item.version}
            </summary>
            {Object.entries(latest).map(([key, current]) => {
              const past = v[key as keyof typeof v];
              return JSON.stringify(past) === JSON.stringify(current) ? null : (
                <div key={key} className="grid grid-cols-2 gap-3 border-t py-2">
                  <strong className="col-span-2">{key}</strong>
                  <del>{String(past ?? "—")}</del>
                  <span>{String(current ?? "—")}</span>
                </div>
              );
            })}
          </details>
        ))}
    </div>
  );
}
function Feedback({ item }: { item: Item }) {
  const { actor, library, mutate } = useMarketingStore();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [parent, setParent] = useState("");
  const notes = library.notes.filter(
    (n) => n.itemId === item.id && (actor !== "client" || !n.internal),
  );
  const reply = notes.find((n) => n.id === parent);
  function save() {
    if (!body.trim()) return;
    if (
      mutate("Commented on " + item.title, (d) => {
        d.library.notes.push({
          id: crypto.randomUUID(),
          itemId: item.id,
          internal: d.actor !== "client" && (internal || !!reply?.internal),
          body: body.trim(),
          version: item.version,
          parent: reply?.id,
          author: d.actor,
          at: new Date(d.now).toISOString(),
        });
      })
    ) {
      setBody("");
      setParent("");
      setInternal(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <h3 className="font-semibold">Feedback</h3>
      {actor !== "client" &&
        item.comments.map((n) => (
          <p key={n.id}>
            <strong>{n.author}</strong> · {n.body}
          </p>
        ))}
      {notes.map((n) => (
        <div key={n.id} className="rounded-lg border p-3 [overflow-wrap:anywhere]">
          <small>
            {n.author} · v{n.version}
            {n.internal ? " · Internal" : ""} · {new Date(n.at).toLocaleString()}
          </small>
          {n.parent && (
            <blockquote className="border-l-2 pl-2 text-muted-foreground">
              {notes.find((t) => t.id === n.parent)?.body}
            </blockquote>
          )}
          <p>{n.body}</p>
          <Button size="sm" variant="ghost" onClick={() => setParent(n.id)}>
            Reply
          </Button>
        </div>
      ))}
      {reply && (
        <Button size="sm" variant="outline" onClick={() => setParent("")}>
          Cancel reply
        </Button>
      )}
      <Textarea
        aria-label="Feedback"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Add feedback"
      />
      <div className="flex flex-wrap items-center gap-3">
        {actor !== "client" && (
          <label>
            <input
              type="checkbox"
              disabled={reply?.internal}
              checked={internal || !!reply?.internal}
              onChange={(e) => setInternal(e.target.checked)}
            />{" "}
            Internal only
          </label>
        )}
        <Button size="sm" disabled={!body.trim()} onClick={save}>
          Add comment
        </Button>
      </div>
    </div>
  );
}
export function ReviewQueue({ campaignId }: { campaignId?: string }) {
  const { state, mutate, campaigns, library, actor, now } = useMarketingStore();
  const { confirm, prompt } = useConfirmationDialog();
  const [selected, setSelected] = useState<string[]>([]);
  const [focus, setFocus] = useState("");
  const items = state.deliverables
    .filter(
      (i) =>
        (!campaignId || i.campaignId === campaignId) &&
        ["needs_review", "changes_requested", "approved"].includes(i.status),
    )
    .sort((a, b) => Number(b.status === "needs_review") - Number(a.status === "needs_review"));
  const active = items.find((i) => i.id === focus) ?? items[0];
  const allowed = canReview(state);
  const batch = items.filter((i) => selected.includes(i.id + "-" + i.version) && !issue(state, i));
  async function approve(rows: Item[]) {
    if (
      !(await confirm({
        title: "Approve content?",
        description: rows
          .map((i) => i.title + " · v" + i.version + " · " + i.channelLabel)
          .join(" / "),
        confirmLabel: "Approve",
      }))
    )
      return;
    if (
      mutate("Approved " + rows.map((i) => i.title + " v" + i.version).join(", "), (d) =>
        reviewContent(d, rows),
      )
    )
      setSelected([]);
  }
  async function requestChanges() {
    const reason = await prompt({
      title: "Request changes",
      label: "Reason",
      multiline: true,
      confirmLabel: "Request changes",
    });
    if (reason?.trim())
      mutate("Changes requested · " + active.title, (d) =>
        reviewContent(d, [active], reason.trim()),
      );
  }
  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
        <strong>Reviews · {items.filter((i) => i.status === "needs_review").length} pending</strong>
        <label className="editorial-select">
          Workspace review
          <select
            value={library.policy}
            disabled={actor !== "owner"}
            onChange={async (ev) => {
              const policy = ev.target.value as ReviewPolicy;
              if (
                await confirm({
                  title: "Change review policy?",
                  description: "Pending reviews will use the new policy.",
                  confirmLabel: "Change policy",
                })
              )
                mutate("Review policy · " + policy, (d) => {
                  if (d.actor !== "owner") throw Error("Owner only");
                  d.library.policy = policy;
                });
            }}
          >
            <option value="solo">Solo</option>
            <option value="internal">Internal</option>
            <option value="client">Client</option>
          </select>
        </label>
        {allowed && (
          <Button variant="outline" disabled={!batch.length} onClick={() => approve(batch)}>
            Approve selected ({batch.length})
          </Button>
        )}
      </div>
      {active ? (
        <div className="editorial-columns">
          <div className="lab-glass-card divide-y">
            {items.map((i) => {
              const key = i.id + "-" + i.version;
              const due = i.editorial?.due;
              return (
                <div className="editorial-row" key={i.id}>
                  {allowed && !issue(state, i) && (
                    <input
                      className="size-4"
                      type="checkbox"
                      aria-label={"Select " + i.title}
                      checked={selected.includes(key)}
                      onChange={(ev) =>
                        setSelected(
                          ev.target.checked
                            ? [...selected, key]
                            : selected.filter((k) => k !== key),
                        )
                      }
                    />
                  )}
                  <button
                    aria-pressed={active === i}
                    onClick={() => setFocus(i.id)}
                    className={
                      "min-w-0 flex-1 text-left text-sm " + (active === i ? "text-primary" : "")
                    }
                  >
                    <strong>
                      {i.title} · v{i.version}
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      {i.channelLabel} · {i.scheduledDayLabel} · {STATUS_META[i.status].label}
                    </span>
                    <span className="text-xs">
                      {i.editorial?.reviewer || library.policy}
                      {due &&
                        " · " +
                          (due < dayAt(now) && i.status === "needs_review" ? "Overdue " : "Due ") +
                          due}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          <div className="lab-section-stack">
            <Preview
              key={active.id}
              item={active}
              brandName={campaigns.find((c) => c.id === active.campaignId)?.name ?? active.owner}
            />
            <div className="lab-glass-card space-y-4">
              {active.status === "needs_review" && (
                <>
                  {issue(state, active) && (
                    <p className="text-sm text-destructive">{issue(state, active)}</p>
                  )}
                  {allowed ? (
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!!issue(state, active)} onClick={() => approve([active])}>
                        Approve
                      </Button>
                      <Button variant="outline" onClick={requestChanges}>
                        Request changes
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm">
                      Awaiting {library.policy === "client" ? "client" : "internal"} review
                    </p>
                  )}
                </>
              )}
              <History item={active} />
              <Feedback key={active.id + actor} item={active} />
            </div>
          </div>
        </div>
      ) : (
        <div className="lab-glass-card">No reviews yet</div>
      )}
    </div>
  );
}
