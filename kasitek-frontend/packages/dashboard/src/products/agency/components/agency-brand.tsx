import { Building2 } from "@/shared/icons";

import { AGENCY_NAME } from "../data/clients";

export function AgencyBrand() {
  return (
    <div className="lab-header-org">
      <span className="lab-product-mark lab-product-mark-agency">
        <Building2 className="size-4" />
      </span>
      <span className="lab-header-org-name">{AGENCY_NAME}</span>
    </div>
  );
}
