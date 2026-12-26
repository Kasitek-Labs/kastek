import { lazy, Suspense, type ReactNode } from "react";
import { designPilotEnabled, vesselDesignPilotEnabled } from "./pilot";

const DesignPilotProvider = designPilotEnabled || vesselDesignPilotEnabled
  ? lazy(async () => {
      const { DashboardDesignProvider } = await import(
        "@/shared/design/theme-bridge"
      );
      return { default: DashboardDesignProvider };
    })
  : null;

export function DesignPilotBoundary({ product, children }: {
  product: "growth" | "agency";
  children: ReactNode;
}) {
  const enabled = product === "growth" ? designPilotEnabled : vesselDesignPilotEnabled;
  if (!enabled || !DesignPilotProvider) return <>{children}</>;

  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" aria-hidden="true" />}>
      <DesignPilotProvider product={product} className="kasitek-design-pilot">
        {children}
      </DesignPilotProvider>
    </Suspense>
  );
}
