import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

export function LabsInnerShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="labs-page inner-page" id="top">
      <SiteHeader />
      {children}
      <SiteFooter />
    </main>
  );
}
