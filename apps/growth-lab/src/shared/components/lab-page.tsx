import * as React from "react";
import { useNavigate } from "react-router";

import {
  DetailSheet as UiDetailSheet,
  EmptyState as UiEmptyState,
  Page as UiPage,
  PageLayout,
  PageSearch,
  Pill,
  StatCard as UiStatCard,
  StatGrid,
  StatStrip,
  TableSurface,
} from "@kasitek-labs/ui/page";

export { PageLayout as LabPageLayout } from "@kasitek-labs/ui/page";
export { TableSurface as LabTableSurface } from "@kasitek-labs/ui/page";
export { PageSearch as LabSearch } from "@kasitek-labs/ui/page";
export { StatStrip as LabStatStrip } from "@kasitek-labs/ui/page";
export { StatGrid as LabStatGrid } from "@kasitek-labs/ui/page";
export { Pill as LabPill } from "@kasitek-labs/ui/page";
export { EmptyState as LabEmptyState } from "@kasitek-labs/ui/page";
export { DetailSheet as LabDetailSheet } from "@kasitek-labs/ui/page";

/** Lab shim: injects the Lab router navigate into the shared page chrome. */
export function LabPage(props: React.ComponentProps<typeof UiPage>) {
  const navigate = useNavigate();
  return <UiPage {...props} onNavigateItem={(href: string) => navigate(href)} />;
}

export function LabStatCard(props: React.ComponentProps<typeof UiStatCard>) {
  const navigate = useNavigate();
  return <UiStatCard {...props} onNavigateItem={(href: string) => navigate(href)} />;
}
