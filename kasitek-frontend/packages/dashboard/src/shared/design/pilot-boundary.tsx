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

export function DesignPilotBoundary({ product, variant = "app", children }: {
  product: "growth" | "agency";
  variant?: "app" | "public";
  children: ReactNode;
}) {
  const enabled = product === "growth" ? designPilotEnabled : vesselDesignPilotEnabled;
  if (!enabled || !DesignPilotProvider) return <>{children}</>;

  const className =
    variant === "public"
      ? "kasitek-design-pilot kasitek-design-public"
      : "kasitek-design-pilot";

  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" aria-hidden="true" />}>
      <DesignPilotProvider product={product} className={className}>
        {children}
      </DesignPilotProvider>
    </Suspense>
  );
}
