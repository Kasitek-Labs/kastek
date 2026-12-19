import * as React from "react";
import { toast } from "sonner";

import {
  defaultConfig,
  enqueue,
  processDue,
  type Attempt,
} from "../delivery-engine";
import { reviewKey, revision } from "../editorial";
import { reviewContent } from "../editorial-reviews";
import type { MarketingDeliverable as Item } from "../marketing-types";
import {
  accountIdentityChanged,
  accountLabel,
  canEditRole,
  canReviewRole,
  makeTarget,
  newCreative,
  resolvePrototypeTarget,
  resolvedTargets,
  reviewNeedsRefresh,
  roleToActor,
  scheduleBlockers,
  scheduleInstant,
  syncPrototypeDestinations,
  targetBlockers,
} from "./logic";
import {
  normalizePrototypeState,
  parsePrototypeState,
  seedPrototypeState,
} from "./fixtures";
import type {
  PrototypeFixtureId,
  PrototypeMediaMeta,
  PrototypeRole,
  PrototypeState,
} from "./types";

export const PROTOTYPE_STORAGE_PREFIX = "kasitek-lab:content-studio:v1:";

export function prototypeStorageKey(fixtureId: PrototypeFixtureId) {
  return PROTOTYPE_STORAGE_PREFIX + fixtureId;
}

export type LoadStatus = "loading" | "ready" | "unavailable";
export type SaveStatus = "idle" | "saving" | "saved" | "failed" | "conflict";

type Change = (draft: PrototypeState) => void;
type ChangeResult = { ok: boolean; error?: string };

function errorText(error: unknown) {
  if (error instanceof DOMException)
    return "Storage unavailable or full. Draft kept in this tab.";
  return error instanceof Error ? error.message : "Could not save changes.";
}

export function actorLabel(state: PrototypeState) {
  if (state.prototype.role === "owner") return "Owner";
  if (state.prototype.role === "editor") return "Editor";
  return state.prototype.workspace.reviewerName;
}

export function contentBlockers(state: PrototypeState, item: Item) {
  const list: string[] = [];
  if (!item.title.trim()) list.push("Add an internal title.");
  if (!item.body.trim()) list.push("Add a caption.");
  const targets = item.editorial?.targets ?? [];
  if (!targets.length) list.push("Select at least one account.");
  for (const target of targets) {
    const resolved = resolvePrototypeTarget(state, item, target);
    const label = accountLabel(resolved.account, target.boundHandle);
    for (const blocker of targetBlockers(resolved, item.thumbnail))
      list.push(`${label}: ${blocker}`);
  }
  return [...new Set(list)];
}

export function accountBlockers(state: PrototypeState, item: Item) {
  const list: string[] = [];
  for (const target of item.editorial?.targets ?? []) {
    const resolved = resolvePrototypeTarget(state, item, target);
    const label = accountLabel(resolved.account, target.boundHandle);
    for (const blocker of resolved.blockers) {
      if (!targetBlockers(resolved, item.thumbnail).includes(blocker))
        list.push(`${label}: ${blocker}`);
    }
  }
  return [...new Set(list)];
}

export function reviewBlockers(state: PrototypeState, item: Item) {
  return contentBlockers(state, item);
}

export function allScheduleBlockers(state: PrototypeState, item: Item) {
  return [...new Set(scheduleBlockers(state, item))];
}

function pushRevision(item: Item) {
  const snapshot = revision(item);
  (item.editorial ??= {}).history = [
    ...(item.editorial?.history ?? []),
    { ...snapshot, version: item.version },
  ].slice(-20);
}

function persistFailure(error: unknown) {
  return errorText(error);
}

export function usePrototypeStore(fixtureId: PrototypeFixtureId, role: PrototypeRole) {
  const key = prototypeStorageKey(fixtureId);
  const [state, setState] = React.useState<PrototypeState | null>(null);
  const stateRef = React.useRef<PrototypeState | null>(null);
  const rawRef = React.useRef<string | null>(null);
  const roleRef = React.useRef<PrototypeRole>(role);
  roleRef.current = role;
  const [loadStatus, setLoadStatus] = React.useState<LoadStatus>("loading");
  const loadStatusRef = React.useRef<LoadStatus>("loading");
  loadStatusRef.current = loadStatus;
  const [loadError, setLoadError] = React.useState("");
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("idle");
  const saveStatusRef = React.useRef<SaveStatus>("idle");
  saveStatusRef.current = saveStatus;
  const [saveError, setSaveError] = React.useState("");
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const saveTimer = React.useRef<number | null>(null);
  const loadTimer = React.useRef<number | null>(null);

  const clearSaveTimer = React.useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
  }, []);

  const installState = React.useCallback((next: PrototypeState, raw: string | null) => {
    stateRef.current = next;
    rawRef.current = raw;
    setState(next);
  }, []);

  React.useEffect(() => {
    clearSaveTimer();
    if (loadTimer.current !== null) window.clearTimeout(loadTimer.current);
    setLoadStatus("loading");
    setLoadError("");
    setSaveStatus("idle");
    setSaveError("");
    setSavedAt(null);
    installState(null as unknown as PrototypeState, null);
    loadTimer.current = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(key);
        let next: PrototypeState;
        let rawToStore: string | null = raw;
        if (raw === null) {
          next = seedPrototypeState(fixtureId, roleRef.current);
          rawToStore = JSON.stringify(next);
          try {
            localStorage.setItem(key, rawToStore);
          } catch {
            rawToStore = null;
          }
        } else {
          next = parsePrototypeState(raw, fixtureId);
        }
        if (next.prototype.role !== roleRef.current) {
          next.prototype.role = roleRef.current;
          next.actor = roleToActor(roleRef.current, next.prototype.workspace.policy);
          next.actorOverride = true;
          normalizePrototypeState(next);
        }
        installState(next, rawToStore);
        setSavedAt(next.prototype.savedAt || null);
        setLoadStatus("ready");
      } catch (error) {
        setLoadError(
          error instanceof SyntaxError
            ? "Saved prototype data is damaged. It was left untouched."
            : errorText(error),
        );
        setLoadStatus("unavailable");
      }
    }, 120);
    return () => {
      if (loadTimer.current !== null) window.clearTimeout(loadTimer.current);
      clearSaveTimer();
    };
  }, [fixtureId, key, installState, clearSaveTimer]);

  React.useEffect(() => {
    if (loadStatus !== "ready") return;
    const current = stateRef.current;
    if (!current || current.prototype.role === role) return;
    runChange("", (d) => {
      d.prototype.role = role;
      d.actor = roleToActor(role, d.prototype.workspace.policy);
      d.actorOverride = true;
    }, { log: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, loadStatus]);

  React.useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== key) return;
      if (event.newValue !== rawRef.current && loadStatusRef.current === "ready") {
        setSaveStatus("conflict");
        setSaveError("Another tab changed this fixture. Your edits are kept in this tab.");
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  const runChange = React.useCallback(
    (label: string, change: Change, options: { log?: boolean } = {}): ChangeResult => {
      const current = stateRef.current;
      if (!current || loadStatusRef.current !== "ready")
        return { ok: false, error: "Workspace is not ready." };
      let next: PrototypeState;
      try {
        next = structuredClone(current);
        next.now = current.now;
        change(next);
        next.prototype.role = roleRef.current;
        next.actor = roleToActor(roleRef.current, next.prototype.workspace.policy);
        next.actorOverride = true;
        next.revision = (next.revision ?? 0) + 1;
        next.prototype.savedAt = next.now;
        if (label && options.log !== false) {
          next.activity = [
            { at: next.now, actor: actorLabel(next), label },
            ...(next.activity ?? []),
          ].slice(0, 500);
        }
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
      installState(next, rawRef.current);
      const serialized = JSON.stringify(next);
      let stored: string | null;
      try {
        stored = localStorage.getItem(key);
      } catch (error) {
        clearSaveTimer();
        setSaveStatus("failed");
        setSaveError(persistFailure(error));
        return { ok: true };
      }
      if (stored !== rawRef.current) {
        clearSaveTimer();
        setSaveStatus("conflict");
        setSaveError("Another tab changed this fixture. Your edits are kept in this tab.");
        return { ok: true };
      }
      try {
        localStorage.setItem(key, serialized);
        rawRef.current = serialized;
        setSavedAt(next.now);
        setSaveStatus("saving");
        setSaveError("");
        clearSaveTimer();
        saveTimer.current = window.setTimeout(() => {
          if (saveStatusRef.current === "saving") setSaveStatus("saved");
        }, 220);
        return { ok: true };
      } catch (error) {
        clearSaveTimer();
        setSaveStatus("failed");
        setSaveError(persistFailure(error));
        return { ok: true };
      }
    },
    [key, clearSaveTimer, installState],
  );

  const retrySave = React.useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    clearSaveTimer();
    try {
      const serialized = JSON.stringify(current);
      localStorage.setItem(key, serialized);
      rawRef.current = serialized;
      setSaveStatus("saving");
      setSaveError("");
      setSavedAt(current.now);
      saveTimer.current = window.setTimeout(() => {
        if (saveStatusRef.current === "saving") setSaveStatus("saved");
      }, 220);
    } catch (error) {
      setSaveStatus("failed");
      setSaveError(persistFailure(error));
    }
  }, [key, clearSaveTimer]);

  const overwriteConflict = React.useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    clearSaveTimer();
    try {
      const serialized = JSON.stringify(current);
      localStorage.setItem(key, serialized);
      rawRef.current = serialized;
      setSaveStatus("saved");
      setSaveError("");
      setSavedAt(current.now);
    } catch (error) {
      setSaveStatus("failed");
      setSaveError(persistFailure(error));
    }
  }, [key, clearSaveTimer]);

  const reloadLatest = React.useCallback(() => {
    try {
      const raw = localStorage.getItem(key);
      const next =
        raw === null
          ? seedPrototypeState(fixtureId, roleRef.current)
          : parsePrototypeState(raw, fixtureId);
      if (next.prototype.role !== roleRef.current) {
        next.prototype.role = roleRef.current;
        next.actor = roleToActor(roleRef.current, next.prototype.workspace.policy);
        normalizePrototypeState(next);
      }
      installState(next, raw);
      setLoadStatus("ready");
      setLoadError("");
      setSaveStatus("idle");
      setSaveError("");
    } catch (error) {
      setLoadError(errorText(error));
      setLoadStatus("unavailable");
    }
  }, [fixtureId, key, installState]);

  const resetFixture = React.useCallback(() => {
    clearSaveTimer();
    try {
      const next = seedPrototypeState(fixtureId, roleRef.current);
      const serialized = JSON.stringify(next);
      localStorage.removeItem(key);
      localStorage.setItem(key, serialized);
      installState(next, serialized);
      setLoadStatus("ready");
      setLoadError("");
      setSaveStatus("saved");
      setSaveError("");
      setSavedAt(next.now);
      toast.success("Fixture reset.");
      return true;
    } catch (error) {
      setSaveStatus("failed");
      setSaveError(persistFailure(error));
      toast.error(errorText(error));
      return false;
    }
  }, [fixtureId, key, clearSaveTimer, installState]);

  const saveItem = React.useCallback(
    (item: Item, options: { label?: string; log?: boolean } = {}) =>
      runChange(
        options.label ?? "",
        (d) => {
          const copy = structuredClone(item);
          copy.editorial = { ...(copy.editorial ?? {}) };
          const existing = d.deliverables.findIndex((entry) => entry.id === copy.id);
          syncPrototypeDestinations(d, copy);
          if (existing >= 0) d.deliverables[existing] = copy;
          else d.deliverables.unshift(copy);
          d.prototype.itemMeta[copy.id] = {
            updatedAt: d.now,
            updatedBy: actorLabel(d),
          };
        },
        { log: options.log ?? false },
      ),
    [runChange],
  );

  const requestReview = React.useCallback(
    (id: string): ChangeResult => {
      const current = stateRef.current;
      if (!current) return { ok: false, error: "Workspace is not ready." };
      if (!canEditRole(current.prototype.role))
        return { ok: false, error: "Review access only." };
      const item = current.deliverables.find((entry) => entry.id === id);
      if (!item) return { ok: false, error: "Content not found." };
      if (item.status === "needs_review" && !reviewNeedsRefresh(current, item))
        return { ok: true };
      if (["scheduled", "published", "live", "preloaded"].includes(item.status))
        return { ok: false, error: "This content is already scheduled or published." };
      const blockers = reviewBlockers(current, item);
      if (blockers.length) return { ok: false, error: blockers.join(" · ") };
      return runChange("Submitted for review · " + (item.title || "Untitled draft"), (d) => {
        const target = d.deliverables.find((entry) => entry.id === id)!;
        pushRevision(target);
        target.version += 1;
        target.status = "needs_review";
        if (target.editorial) {
          delete target.editorial.reviewKey;
          delete target.editorial.decisions;
        }
        d.prototype.itemMeta[id] = { updatedAt: d.now, updatedBy: actorLabel(d) };
      });
    },
    [runChange],
  );

  const approve = React.useCallback(
    (id: string): ChangeResult => {
      const current = stateRef.current;
      if (!current) return { ok: false, error: "Workspace is not ready." };
      if (!canReviewRole(current)) return { ok: false, error: "Review permission required." };
      const item = current.deliverables.find((entry) => entry.id === id);
      if (!item) return { ok: false, error: "Content not found." };
      if (item.status !== "needs_review")
        return { ok: false, error: "Submit a revision first." };
      if (reviewNeedsRefresh(current, item))
        return { ok: false, error: "Content changed. Resubmit for review." };
      const blockers = contentBlockers(current, item);
      if (blockers.length) return { ok: false, error: blockers.join(" · ") };
      return runChange("Approved · " + (item.title || "Untitled draft"), (d) => {
        const target = d.deliverables.find((entry) => entry.id === id)!;
        reviewContent(d, [target]);
      });
    },
    [runChange],
  );

  const requestChanges = React.useCallback(
    (id: string, reason: string): ChangeResult => {
      const current = stateRef.current;
      if (!current) return { ok: false, error: "Workspace is not ready." };
      if (!canReviewRole(current)) return { ok: false, error: "Review permission required." };
      const item = current.deliverables.find((entry) => entry.id === id);
      if (!item) return { ok: false, error: "Content not found." };
      if (!reason.trim()) return { ok: false, error: "Add a reason for changes." };
      if (item.status !== "needs_review")
        return { ok: false, error: "Submit a revision first." };
      return runChange("Requested changes · " + (item.title || "Untitled draft"), (d) => {
        const target = d.deliverables.find((entry) => entry.id === id)!;
        reviewContent(d, [target], reason.trim());
      });
    },
    [runChange],
  );

  const schedule = React.useCallback(
    (id: string): ChangeResult => {
      const current = stateRef.current;
      if (!current) return { ok: false, error: "Workspace is not ready." };
      if (current.actor !== "owner")
        return { ok: false, error: "Owner permission required to schedule." };
      const item = current.deliverables.find((entry) => entry.id === id);
      if (!item) return { ok: false, error: "Content not found." };
      if (
        item.status === "scheduled" ||
        current.delivery.attempts.some(
          (attempt) => attempt.deliverableId === id && attempt.occurrence === "once",
        )
      )
        return { ok: true };
      const blockers = allScheduleBlockers(current, item);
      if (blockers.length) return { ok: false, error: blockers.join(" · ") };
      return runChange("Scheduled · " + (item.title || "Untitled draft"), (d) => {
        const targetItem = d.deliverables.find((entry) => entry.id === id)!;
        const resolved = resolvedTargets(d, targetItem);
        if (!resolved.length) throw Error("Select at least one account.");
        const dues = resolved.map((entry) => {
          const due = scheduleInstant(d, targetItem, entry.target);
          if (!Number.isFinite(due) || due <= d.now)
            throw Error("Choose a future date and time.");
          return due;
        });
        const uniform = dues.every((due) => due === dues[0]);
        if (uniform) {
          enqueue(d, targetItem, dues[0], resolved.length);
        } else {
          const campaign = d.campaigns.find((entry) => entry.id === targetItem.campaignId);
          const fingerprint = JSON.stringify([
            reviewKey(targetItem, campaign),
            d.delivery.config[targetItem.id] ?? defaultConfig(),
          ]);
          for (const [index, entry] of resolved.entries()) {
            const attempt: Attempt = {
              id: JSON.stringify([
                targetItem.id,
                "once",
                "acct:" + entry.target.accountId,
              ]),
              deliverableId: targetItem.id,
              campaignId: targetItem.campaignId,
              occurrence: "once",
              destinationId: "acct:" + entry.target.accountId,
              provider: entry.target.provider,
              destination: accountLabel(entry.account, entry.target.boundHandle),
              message: entry.caption,
              at: d.now,
              due: dues[index],
              status: "queued",
              costMinor: 0,
              version: targetItem.version,
              fingerprint,
              history: [
                {
                  actor: actorLabel(d),
                  status: "queued",
                  at: d.now,
                  reason: "Launch confirmed",
                },
              ],
            };
            d.delivery.attempts.push(attempt);
          }
          targetItem.status = "scheduled";
        }
        d.prototype.itemMeta[id] = { updatedAt: d.now, updatedBy: actorLabel(d) };
      });
    },
    [runChange],
  );

  const advanceTime = React.useCallback(
    (ms: number) =>
      runChange("", (d) => {
        d.now += ms;
        processDue(d);
        processDue(d);
        processDue(d);
        d.prototype.savedAt = d.now;
      }, { log: false }),
    [runChange],
  );

  const reconnectAccount = React.useCallback(
    (accountId: string) =>
      runChange("Reconnected account", (d) => {
        const account = d.prototype.accounts.find((entry) => entry.id === accountId);
        if (!account) throw Error("Account unavailable.");
        account.status = "connected";
        account.statusReason = undefined;
        for (const item of d.deliverables) syncPrototypeDestinations(d, item);
      }),
    [runChange],
  );

  const simulateExternalRename = React.useCallback(
    (accountId: string) =>
      runChange("Simulated external account rename", (d) => {
        const account = d.prototype.accounts.find((entry) => entry.id === accountId);
        if (!account) throw Error("Account unavailable.");
        if (!account.handle.endsWith(".moved")) {
          account.handle = account.handle + ".moved";
          account.externalId = account.externalId + "_moved";
        }
        for (const item of d.deliverables) syncPrototypeDestinations(d, item);
      }),
    [runChange],
  );

  const confirmAccountIdentity = React.useCallback(
    (itemId: string, accountId: string) =>
      runChange("Confirmed changed external account", (d) => {
        const item = d.deliverables.find((entry) => entry.id === itemId);
        const account = d.prototype.accounts.find((entry) => entry.id === accountId);
        if (!item || !account) throw Error("Account or content unavailable.");
        const target = item.editorial?.targets?.find((entry) => entry.accountId === accountId);
        if (!target || !accountIdentityChanged(target, account))
          throw Error("Account identity has not changed.");
        target.boundExternalId = account.externalId;
        target.boundHandle = account.handle;
        syncPrototypeDestinations(d, item);
      }),
    [runChange],
  );

  const addMedia = React.useCallback(
    (asset: PrototypeState["media"][number], meta: PrototypeMediaMeta, fileData?: string) =>
      runChange("Uploaded media · " + asset.name, (d) => {
        d.media.unshift(asset);
        d.prototype.mediaMeta[asset.id] = meta;
        if (fileData) d.library.files[asset.id] = fileData;
      }),
    [runChange],
  );

  const updateMediaMeta = React.useCallback(
    (mediaId: string, patch: Partial<PrototypeMediaMeta>) =>
      runChange("", (d) => {
        d.prototype.mediaMeta[mediaId] = {
          ...(d.prototype.mediaMeta[mediaId] ?? {}),
          ...patch,
        };
      }, { log: false }),
    [runChange],
  );

  const archiveMedia = React.useCallback(
    (mediaId: string, archive: boolean) =>
      runChange(archive ? "Archived media" : "Restored media", (d) => {
        if (archive) {
          if (!d.library.archived.includes(mediaId)) d.library.archived.push(mediaId);
        } else {
          d.library.archived = d.library.archived.filter((id) => id !== mediaId);
        }
      }),
    [runChange],
  );

  const createDraft = React.useCallback(
    (context?: { date?: string; seriesId?: string; campaignId?: string }) => {
      const current = stateRef.current;
      if (!current) return undefined;
      return newCreative(current, context);
    },
    [],
  );

  return {
    key,
    state,
    fixtureId,
    role,
    loadStatus,
    loadError,
    saveStatus,
    saveError,
    savedAt,
    runChange,
    saveItem,
    requestReview,
    approve,
    requestChanges,
    schedule,
    advanceTime,
    reconnectAccount,
    simulateExternalRename,
    confirmAccountIdentity,
    addMedia,
    updateMediaMeta,
    archiveMedia,
    createDraft,
    retrySave,
    overwriteConflict,
    reloadLatest,
    resetFixture,
  };
}

export type PrototypeStore = ReturnType<typeof usePrototypeStore>;
