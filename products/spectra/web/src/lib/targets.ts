import type { NexusTargetConfig, Suite, Target } from "./types";

type TargetLike = Pick<Target, "name" | "kind" | "config" | "sample">;

export function targetOptionLabel(target: Pick<Target, "name" | "kind" | "config">): string {
  if (target.kind === "fixture") {
    return `${target.name} · sample ${(target.config as { variant?: string }).variant ?? "fixture"}`;
  }
  if (target.kind === "codex" || target.kind === "opencode") {
    const config = target.config as { command?: string; version?: string };
    return `${target.name} · ${target.kind === "codex" ? "Codex" : "OpenCode"}${config.version ? ` ${config.version}` : ""}`;
  }
  if (target.kind === "nexus") {
    const config = target.config as NexusTargetConfig;
    const revision = config.agentVersion !== undefined ? `v${config.agentVersion}` : `revision ${config.versionId.slice(0, 8)}`;
    return `Nexus · ${config.agentName ?? config.agentId} · ${revision}`;
  }
  return `${target.name} · HTTP JSON`;
}

export function defaultTarget<T extends TargetLike>(targets: T[]): T | null {
  const real = targets.filter((target) => !target.sample);
  return (
    real.find((target) => target.kind === "nexus") ??
    real.find((target) => target.kind !== "fixture") ??
    real[0] ??
    targets.find(
      (target) => target.sample && target.kind === "fixture" && (target.config as { variant?: string }).variant === "good",
    ) ??
    targets.find((target) => target.kind === "nexus") ??
    targets[0] ??
    null
  );
}

export function defaultSuite<T extends Pick<Suite, "sample">>(suites: T[]): T | null {
  return suites.find((suite) => !suite.sample) ?? suites.find((suite) => suite.sample) ?? suites[0] ?? null;
}
