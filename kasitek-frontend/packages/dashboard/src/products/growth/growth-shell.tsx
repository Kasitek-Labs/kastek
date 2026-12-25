import { lazy, Suspense } from "react";
import { AppShell } from "@/shared/shell/app-shell";
import { OrgMenu } from "@/shared/shell/org-menu";
import { growthProduct } from "@/shared/products";
import { designPilotEnabled } from "@/shared/design/pilot";

const DesignPilotProvider = designPilotEnabled
  ? lazy(async () => {
      const { DashboardDesignProvider } = await import(
        "@/shared/design/theme-bridge"
      );
      return { default: DashboardDesignProvider };
    })
  : null;

function RippleShell() {
  return (
    <AppShell
      product={growthProduct}
      brand={
        <OrgMenu
          product={growthProduct}
          mark={
            <>
              <img
                src="/ripple/svg/ripple-mark-on-light.svg"
                alt=""
                className="lab-brand-mark ripple-mark ripple-mark-light"
              />
              <img
                src="/ripple/svg/ripple-mark-on-dark.svg"
                alt=""
                className="lab-brand-mark ripple-mark ripple-mark-dark"
              />
            </>
          }
        />
      }
    />
  );
}

export function GrowthShell() {
  if (!DesignPilotProvider) return <RippleShell />;

  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" aria-hidden="true" />}>
      <DesignPilotProvider product="growth" className="kasitek-design-pilot">
        <RippleShell />
      </DesignPilotProvider>
    </Suspense>
  );
}
