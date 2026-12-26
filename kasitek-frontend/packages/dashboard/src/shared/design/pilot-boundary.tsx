import { lazy, Suspense, type ReactNode } from "react";

const DashboardDesignProvider = lazy(async () => {
  const { DashboardDesignProvider } = await import(
    "@/shared/design/theme-bridge"
  );
  return { default: DashboardDesignProvider };
});

export function DesignPilotBoundary({ product, variant = "app", children }: {
  product: "growth" | "agency";
  variant?: "app" | "public";
  children: ReactNode;
}) {
  const className =
    variant === "public"
      ? "kasitek-design-pilot kasitek-design-public"
      : "kasitek-design-pilot";

  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" aria-hidden="true" />}>
      <DashboardDesignProvider product={product} className={className}>
        {children}
      </DashboardDesignProvider>
    </Suspense>
  );
}
