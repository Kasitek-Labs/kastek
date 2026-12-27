import * as React from "react";
import { Link } from "react-router";

import {
  Bot,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  MessageCircle,
  Sparkles,
} from "@/shared/icons";
import { LabPill } from "@/shared/components/lab-page";
import { cn } from "@kasitek-labs/ui/utils";

import type {
  AgentCategory,
  AgentRecord,
  AgentRun,
  AgentRunAction,
  AgentRunStatus,
  AgentStatus,
  AgentTemplate,
} from "./types";
import { AGENT_CATEGORY_LABELS } from "./templates";

export function agentInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AgentAvatar({
  name,
  initials,
  tone = "amber",
  size = "md",
  label = "AI agent",
}: {
  name?: string;
  initials?: string;
  tone?: string;
  size?: "sm" | "md" | "lg";
  label?: string;
}) {
  const text = initials || agentInitials(name || "AI");
  return (
    <span
      className={cn(
        "agent-avatar",
        size === "sm" && "agent-avatar-sm",
        size === "lg" && "agent-avatar-lg",
      )}
      data-tone={tone}
      role="img"
      aria-label={`${name ? `${name} · ` : ""}${label}`}
    >
      <span className="agent-avatar-mark" aria-hidden="true">
        <Sparkles className="size-3" />
      </span>
      <span className="agent-avatar-initials">{text}</span>
    </span>
  );
}

export function AgentStatusPill({ status }: { status: AgentStatus }) {
  const tone =
    status === "active"
      ? "success"
      : status === "paused"
        ? "warning"
        : status === "draft"
          ? "info"
          : "neutral";
  const label =
    status === "active"
      ? "Active"
      : status === "paused"
        ? "Paused"
        : status === "draft"
          ? "Draft"
          : "Archived";
  return <LabPill tone={tone}>{label}</LabPill>;
}

export function RunStatusPill({ status }: { status: AgentRunStatus }) {
  const tone =
    status === "completed"
      ? "success"
      : status === "failed"
        ? "danger"
        : status === "awaiting_approval" || status === "blocked"
          ? "warning"
          : status === "handed_over"
            ? "info"
            : "neutral";
  const label =
    status === "awaiting_approval"
      ? "Awaiting approval"
      : status === "handed_over"
        ? "Handed over"
        : status.charAt(0).toUpperCase() + status.slice(1);
  return <LabPill tone={tone}>{label}</LabPill>;
}

export function ActionStatusPill({ status }: { status: AgentRunAction["status"] }) {
  const tone =
    status === "executed"
      ? "success"
      : status === "failed"
        ? "danger"
        : status === "blocked" || status === "expired" || status === "changes_requested"
          ? "warning"
          : status === "rejected"
            ? "danger"
            : status === "suggested"
              ? "info"
              : "neutral";
  const label = status
    .replaceAll("_", " ")
    .replace(/^./, (value) => value.toUpperCase());
  return <LabPill tone={tone}>{label}</LabPill>;
}

export function AiTeamPill({ children = "AI agent" }: { children?: React.ReactNode }) {
  return (
    <span className="agent-ai-pill">
      <Bot className="size-3" />
      {children}
    </span>
  );
}

export function CategoryPill({ category }: { category: AgentCategory }) {
  return <LabPill tone="neutral">{AGENT_CATEGORY_LABELS[category]}</LabPill>;
}

export function TemplateCard({
  template,
  onUse,
  onOpen,
}: {
  template: AgentTemplate;
  onUse: () => void;
  onOpen: () => void;
}) {
  return (
    <article className="lab-glass-card agent-template-card" data-agent-template={template.id}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <AgentAvatar name={template.name} tone="slate" size="sm" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{template.name}</h3>
            <p className="text-xs text-muted-foreground">{template.role}</p>
          </div>
        </div>
        <CategoryPill category={template.category} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{template.summary}</p>
      <ul className="agent-mini-list mt-3">
        {template.responsibilities.slice(0, 2).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="agent-chip">Knowledge: {template.requiredKnowledge.length} required</span>
        <span className="agent-chip">Approval-gated actions</span>
        {template.customerFacing ? <span className="agent-chip">Separate prototype</span> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
        <button
          type="button"
          className="lab-glass-btn inline-flex min-h-8 items-center rounded-md bg-[var(--kt-accent)] px-3 text-xs font-medium text-white hover:opacity-90"
          onClick={onUse}
        >
          {template.customerFacing ? "Start prototype" : "Use template"}
        </button>
        <button
          type="button"
          className="lab-glass-btn inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary"
          onClick={onOpen}
        >
          Details
        </button>
      </div>
    </article>
  );
}

export function EvidenceList({
  evidence,
}: {
  evidence: AgentRun["evidence"];
}) {
  if (!evidence.length) {
    return <p className="text-xs text-muted-foreground">No evidence sources were available.</p>;
  }
  return (
    <ul className="agent-evidence-list">
      {evidence.map((item) => (
        <li key={item.id}>
          <span className="font-medium text-foreground">{item.label}</span>
          <span className="text-muted-foreground"> · {item.source}</span>
          <span className="block text-[11px] text-muted-foreground">{item.detail}</span>
          {item.recordHref ? (
            <Link to={item.recordHref} className="text-[11px] font-medium text-primary hover:underline">
              Open linked record →
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function RunOutputList({ outputs }: { outputs: AgentRun["outputs"] }) {
  if (!outputs.length) return null;
  return (
    <ul className="agent-output-list">
      {outputs.map((output, index) => {
        const Icon =
          output.kind === "deliverable"
            ? FileText
            : output.kind === "reply"
              ? MessageCircle
              : output.kind === "task"
                ? CheckCircle2
                : Clock3;
        const content = (
          <>
            <Icon className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-foreground">{output.label}</span>
              <span className="block whitespace-pre-wrap text-[11px] text-muted-foreground">
                {output.detail}
              </span>
            </span>
          </>
        );
        return (
          <li key={`${output.kind}_${output.id ?? output.label}_${index}`}>
            {output.href ? (
              <Link to={output.href} className="flex items-start gap-2 hover:underline">
                {content}
              </Link>
            ) : (
              <div className="flex items-start gap-2">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AgentScopeChip({
  agent,
  scopeLabel,
}: {
  agent: Pick<AgentRecord, "scopeKind">;
  scopeLabel: string;
}) {
  const label =
    agent.scopeKind === "personal"
      ? `Personal · ${scopeLabel}`
      : agent.scopeKind === "agency_client"
        ? `Client · ${scopeLabel}`
        : agent.scopeKind === "agency_portfolio"
          ? `Vessel · ${scopeLabel}`
          : `Workspace · ${scopeLabel}`;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
      <Eye className="size-3" />
      {label}
    </span>
  );
}

export function AgentSectionHeader({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {detail ? <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function NoAgentsYet({
  canCreate,
  onCreate,
  onTemplates,
}: {
  canCreate: boolean;
  onCreate: () => void;
  onTemplates: () => void;
}) {
  return (
    <div className="lab-glass-card agent-empty">
      <span className="agent-empty-mark" aria-hidden="true">
        <Bot className="size-5" />
      </span>
      <h2>No agents yet</h2>
      <p>Create a teammate for recurring marketing, content or customer work.</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {canCreate ? (
          <button
            type="button"
            className="lab-glass-btn inline-flex min-h-9 items-center rounded-md bg-[var(--kt-accent)] px-3 text-sm font-medium text-white hover:opacity-90"
            onClick={onCreate}
          >
            Create agent
          </button>
        ) : null}
        <button
          type="button"
          className="lab-glass-btn inline-flex min-h-9 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary"
          onClick={onTemplates}
        >
          Browse templates
        </button>
      </div>
    </div>
  );
}
