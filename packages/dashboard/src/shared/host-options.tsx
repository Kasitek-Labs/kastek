import * as React from "react";

export type DashboardOptions = {
  agencyLanding?: React.ReactNode;
  landingAtRoot?: boolean;
  growthEntryRedirect?: string;
};

const DashboardHostContext = React.createContext<DashboardOptions>({});

export function DashboardHostProvider({
  options,
  children,
}: {
  options?: DashboardOptions;
  children: React.ReactNode;
}) {
  const value = React.useMemo<DashboardOptions>(() => options ?? {}, [options]);
  return (
    <DashboardHostContext.Provider value={value}>
      {children}
    </DashboardHostContext.Provider>
  );
}

export function useDashboardHostOptions(): DashboardOptions {
  return React.useContext(DashboardHostContext);
}
