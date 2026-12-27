import type { CloudDeploymentStatus, CloudHostStatus } from "@kasitek-labs/contracts";
import type { StatusTone } from "@kasitek-labs/ui/feedback";

export function hostStatusTone(status: CloudHostStatus): StatusTone {
  switch (status) {
    case "connected":
      return "success";
    case "unreachable":
      return "danger";
    case "pending":
      return "warning";
    case "disabled":
      return "neutral";
  }
}

export function deploymentStatusTone(status: CloudDeploymentStatus): StatusTone {
  switch (status) {
    case "running":
      return "success";
    case "failed":
      return "danger";
    case "provisioning":
      return "warning";
    case "stopped":
      return "neutral";
  }
}

export function hostStatusLabel(status: CloudHostStatus): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "unreachable":
      return "Unreachable";
    case "pending":
      return "Pending";
    case "disabled":
      return "Disabled";
  }
}

export function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function formatShortDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
