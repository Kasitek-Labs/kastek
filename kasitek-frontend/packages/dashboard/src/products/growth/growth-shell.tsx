import { DesignPilotBoundary } from "@/shared/design/pilot-boundary";
import { AppShell } from "@/shared/shell/app-shell";
import { OrgMenu } from "@/shared/shell/org-menu";
import { growthProduct } from "@/shared/products";
export function GrowthShell() {
  return (
    <DesignPilotBoundary product="growth">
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
    </DesignPilotBoundary>
  );
}
