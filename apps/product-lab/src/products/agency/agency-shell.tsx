import { AppShell } from "@/shared/shell/app-shell";
import { agencyProduct } from "@/shared/products";

import { AgencyBrand } from "./components/agency-brand";

export function AgencyShell() {
  return <AppShell product={agencyProduct} brand={<AgencyBrand />} />;
}
