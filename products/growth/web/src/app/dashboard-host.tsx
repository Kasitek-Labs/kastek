import * as React from "react";
import { Outlet } from "react-router";

const LazyDashboardContent = React.lazy(() =>
  import("@kasitek-labs/dashboard/mount").then((m) => ({
    default: m.DashboardContent,
  })),
);

function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}
    >
      Loading…
    </div>
  );
}

export default function DashboardHost() {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <>
        <DashboardLoading />
        <Outlet />
      </>
    );
  }

  return (
    <>
      <React.Suspense fallback={<DashboardLoading />}>
        <LazyDashboardContent
          product="growth"
          options={{ growthEntryRedirect: "/" }}
        />
      </React.Suspense>
      <Outlet />
    </>
  );
}
