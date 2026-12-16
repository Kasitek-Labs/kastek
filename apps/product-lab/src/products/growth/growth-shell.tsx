import { AppShell } from "@/shared/shell/app-shell";
import { OrgMenu } from "@/shared/shell/org-menu";
import { growthProduct } from "@/shared/products";

export function GrowthShell() {
  return (
    <AppShell
      product={growthProduct}
      brand={
        <OrgMenu
          product={growthProduct}
          mark={<img src="/logo.svg" alt="" className="lab-brand-mark" />}
        />
      }
    />
  );
}
