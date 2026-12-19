import { Building2 } from "@/shared/icons";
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
            <span className="lab-product-mark lab-product-mark-agency">
              <Building2 className="size-4" />
            </span>
          }
        />
      }
    />
  );
}
