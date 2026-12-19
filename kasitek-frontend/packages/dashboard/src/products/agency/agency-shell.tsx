import { AppShell } from "@/shared/shell/app-shell";
import { OrgMenu } from "@/shared/shell/org-menu";
import { agencyProduct } from "@/shared/products";

export function AgencyShell() {
  return (
    <AppShell
      product={agencyProduct}
      brand={
        <OrgMenu
          product={agencyProduct}
          mark={
            <>
              <img
                src="/vessel/svg/vessel-mark-on-light.svg"
                alt=""
                className="lab-brand-mark vessel-mark vessel-mark-light"
              />
              <img
                src="/vessel/svg/vessel-mark-on-dark.svg"
                alt=""
                className="lab-brand-mark vessel-mark vessel-mark-dark"
              />
            </>
          }
        />
      }
    />
  );
}
