"use client";

import { AgencyShell } from '@/components/agency-shell';
import { useEmbeddedWorkspace } from '@/lib/embedded-workspace';

export function Layout({children}:{children:React.ReactNode}) {
  const embedded = useEmbeddedWorkspace();
  if (embedded) return <>{children}</>;
  return <AgencyShell>{children}</AgencyShell>;
}
