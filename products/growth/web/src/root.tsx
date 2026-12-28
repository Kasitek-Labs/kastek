import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError, isRouteErrorResponse, Link, useNavigation } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/query-client";
import PwaRegister from "./components/pwa-register";

const themeInitScript = `
(() => {
  const root = document.documentElement;
  let stored = null;
  try {
    stored = localStorage.getItem("kasitek-dashboard-theme");
    if (stored === null) stored = localStorage.getItem("kasitek-lab-theme");
  } catch {}
  const mode = stored === "dark" || stored === "system" ? stored : "light";
  const resolved = mode === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : mode;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
})();
`;

export const meta = () => [{ name: "robots", content: "noindex, nofollow" }];
export function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head>
    <meta charSet="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#111316" /><link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" type="image/svg+xml" href="/ripple/icons/favicon.svg" /><link rel="icon" type="image/png" sizes="192x192" href="/ripple/icons/icon-192.png" /><link rel="icon" type="image/png" sizes="512x512" href="/ripple/icons/icon-512.png" /><link rel="apple-touch-icon" href="/ripple/icons/apple-touch-icon.png" /><Meta /><Links /><script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
  </head><body style={{ margin: 0, background: "var(--kt-bg, light-dark(#f4f5f6, #141416))", color: "var(--kt-ink, light-dark(#202228, #f2f2f4))", fontFamily: "var(--font-geist, ui-sans-serif), system-ui, sans-serif", WebkitFontSmoothing: "antialiased" }}>{children}<ScrollRestoration /><Scripts /></body></html>;
}
function NavigationProgress() {
  const navigation = useNavigation();
  return navigation.state === "idle" ? null : (
    <div
      role="progressbar"
      aria-label="Loading page"
      style={{
        position: "fixed",
        inset: "0 0 auto 0",
        zIndex: 100,
        height: 4,
        background: "var(--kt-accent, light-dark(#be3217, #ff927b))",
      }}
    />
  );
}
export default function App() {
  return <QueryClientProvider client={queryClient}><NavigationProgress /><Outlet /><PwaRegister /></QueryClientProvider>;
}
export function HydrateFallback() {
  return (
    <main
      aria-label="Loading workspace"
      aria-busy="true"
      style={{
        maxWidth: "80rem",
        margin: "0 auto",
        padding: 32,
        display: "grid",
        gap: 24,
        color: "var(--kt-ink, light-dark(#202228, #f2f2f4))",
      }}
    >
      <div
        style={{
          height: 32,
          width: 192,
          borderRadius: 6,
          background: "var(--kt-hover, light-dark(#eceef0, #2c2c30))",
        }}
      />
      <div
        style={{
          height: 192,
          borderRadius: 6,
          background: "var(--kt-hover, light-dark(#eceef0, #2c2c30))",
        }}
      />
    </main>
  );
}
export function ErrorBoundary() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main
      style={{
        maxWidth: "32rem",
        margin: "0 auto",
        padding: 32,
        display: "grid",
        gap: 16,
        color: "var(--kt-ink, light-dark(#202228, #f2f2f4))",
      }}
    >
      <title>{missing ? "Page not found" : "Unable to load workspace"}</title>
      <meta name="robots" content="noindex" />
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: 1.3 }}>
        {missing ? "Page not found" : "Unable to load workspace"}
      </h1>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--kt-muted, light-dark(#616773, #aaaab4))" }}>
        {missing ? "Check the address and try again." : "Try again in a moment."}
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 14 }}>
        <Link to="/" style={{ color: "var(--kt-accent, light-dark(#be3217, #ff927b))", textDecoration: "underline", textUnderlineOffset: 3 }}>
          Home
        </Link>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: 0,
            border: 0,
            background: "transparent",
            color: "var(--kt-ink, light-dark(#202228, #f2f2f4))",
            font: "inherit",
            textDecoration: "underline",
            textUnderlineOffset: 3,
            cursor: "pointer",
          }}
        >
          Retry
        </button>
      </div>
    </main>
  );
}
