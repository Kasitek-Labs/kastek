import { useEffect } from "react";

import { useOptionalRealAuth } from "@/shared/auth/real-auth";

export function usePageTitle(title: string) {
  const realAuth = useOptionalRealAuth();
  const hasTenantBrand =
    realAuth?.mode === "real" &&
    realAuth.product === "agency" &&
    Boolean(realAuth.tenantContext.workspace || realAuth.tenantContext.branding);
  const resolved = hasTenantBrand && realAuth ? realAuth.brandName : title;

  useEffect(() => {
    document.title = resolved;
  }, [resolved]);
}
