import { useEffect, useMemo, type ReactNode } from "react";
import { useLocation } from "react-router";

import {
  SharedDesignProvider,
  useSharedDesignContext,
  type SharedDesignAccent,
} from "@kasitek-labs/ui/design-provider";

import { isPublicPathname } from "@/shared/public/public-routes";
import {
  DASHBOARD_APPEARANCE_STORAGE_NAMESPACE,
  migrateLegacyDashboardAppearance,
} from "@/shared/theme";
import "./pilot-theme.css";
import "../shell/pilot-shell.css";
import "../shell/pilot-topbar.css";

if (typeof window !== "undefined") {
  migrateLegacyDashboardAppearance();
}

export type DashboardDesignProduct = "growth" | "agency" | "demo";

function resolveProductAccent(
  product: DashboardDesignProduct,
  pathname: string,
): SharedDesignAccent {
  if (product === "growth") return "ripple";
  if (product === "agency") return "vessel";
  if (pathname === "/growth" || pathname.startsWith("/growth/")) return "ripple";
  if (
    pathname === "/agency" ||
    pathname.startsWith("/agency/") ||
    pathname.startsWith("/portal/")
  ) {
    return "vessel";
  }
  return "teal";
}

function SyncProductAccent({ accent }: { accent: SharedDesignAccent }) {
  const shared = useSharedDesignContext();
  const currentAccent = shared?.appearance.accent;
  const updateAppearance = shared?.updateAppearance;

  useEffect(() => {
    if (!updateAppearance || currentAccent === accent) return;
    updateAppearance({ accent });
  }, [accent, currentAccent, updateAppearance]);

  return null;
}

/**
 * Single dashboard design root. It owns appearance persistence under the
 * `dashboard` namespace and the shared body portal root, and switches the
 * canonical public surface class per route without remounting the provider.
 */
export function DashboardDesignProvider({
  product,
  children,
}: {
  product: DashboardDesignProduct;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const accent = resolveProductAccent(product, pathname);
  const isPublic = isPublicPathname(pathname);
  const className = isPublic ? "kasitek-design-public" : undefined;
  const defaultValue = useMemo(
    () => ({ theme: "light" as const, accent, motion: "system" as const }),
    [accent],
  );

  return (
    <SharedDesignProvider
      defaultValue={defaultValue}
      persist
      storageNamespace={DASHBOARD_APPEARANCE_STORAGE_NAMESPACE}
      className={className}
      data-dashboard-root=""
      data-dashboard-surface={isPublic ? "public" : "app"}
    >
      <SyncProductAccent accent={accent} />
      {children}
    </SharedDesignProvider>
  );
}
