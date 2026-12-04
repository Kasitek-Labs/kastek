import { useId, useState, type CSSProperties, type ReactNode } from "react";
import type { PortalDesign } from "@kasitek-labs/contracts/agency-portal";
import { Building2 } from "lucide-react";
import Link from "@/lib/link";
import "@/styles/agency-portal.css";

type PortalPage = "welcome" | "sign-in" | "workspace";

type Props = {
  design: PortalDesign;
  page: PortalPage;
  preview?: boolean;
  children?: ReactNode;
  signInHref?: string;
  workspaceName?: string;
  onWorkspaceLink?: (value: string) => void;
  workspaceError?: string;
  workspacePending?: boolean;
};

function readableOn(colour: string) {
  const rgb = /^#([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(colour);
  if (!rgb) return "#fff";
  const [red, green, blue] = rgb.slice(1).map((hex) => {
    const channel = Number.parseInt(hex, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  return luminance > 0.179 ? "#000" : "#fff";
}

function WorkspaceLinkForm({
  onContinue,
  error,
  pending,
}: {
  onContinue?: (value: string) => void;
  error?: string;
  pending?: boolean;
}) {
  const id = useId();
  const [link, setLink] = useState("");
  return (
    <>
      <h1>Sign in</h1>
      <p>Open the workspace link from your invitation.</p>
      <form
        className="agency-portal-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) onContinue?.(link);
        }}
      >
        <label htmlFor={id}>Workspace link</label>
        <input
          id={id}
          value={link}
          onChange={(event) => setLink(event.target.value)}
          required
          disabled={pending}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
        <button className="agency-portal-action" type="submit" disabled={pending}>
          {pending ? "Opening…" : "Continue"}
        </button>
      </form>
    </>
  );
}

export function AgencyPortalView({
  design,
  page,
  preview = false,
  children,
  signInHref = "/portal?screen=sign-in",
  workspaceName,
  onWorkspaceLink,
  workspaceError,
  workspacePending,
}: Props) {
  const Main = preview ? "div" : "main";
  const primary = /^#[a-f\d]{6}$/i.test(design.primaryColor) ? design.primaryColor : "#0f766e";
  const secondary = /^#[a-f\d]{6}$/i.test(design.secondaryColor) ? design.secondaryColor : "#e0f2f1";
  const colours = {
    "--portal-primary": primary,
    "--portal-button-text": readableOn(primary),
    "--portal-secondary": secondary,
  } as CSSProperties;
  const wordmark = (
    <>
      {design.logoUrl ? <img src={design.logoUrl} alt="" /> : <Building2 aria-hidden="true" size={26} />}
      <span>{design.displayName}</span>
    </>
  );

  return (
    <div className="agency-portal-view" data-preview={preview || undefined} style={colours}>
      <header className="agency-portal-header">
        {preview || page === "workspace" ? (
          <span className="agency-portal-wordmark">{wordmark}</span>
        ) : (
          <Link href="/portal" className="agency-portal-wordmark">{wordmark}</Link>
        )}
        {design.supportEmail ? (
          <a href={`mailto:${design.supportEmail}`}>Support</a>
        ) : null}
      </header>

      {page === "welcome" && (
        <Main className="agency-portal-welcome" data-layout={design.layout} data-image={Boolean(design.coverImageUrl)}>
          <div className="agency-portal-welcome-copy">
            <h1>{design.headline || `Welcome to ${design.displayName}`}</h1>
            {design.welcomeMessage ? <p>{design.welcomeMessage}</p> : null}
            <Link href={signInHref} className="agency-portal-action">Sign in</Link>
          </div>
          {design.coverImageUrl ? <img className="agency-portal-cover" src={design.coverImageUrl} alt="" /> : null}
        </Main>
      )}

      {page === "sign-in" && (
        <Main className="agency-portal-sign-in">
          <div className="agency-portal-sign-in-content">
            {children ?? <WorkspaceLinkForm onContinue={onWorkspaceLink} error={workspaceError} pending={workspacePending} />}
          </div>
        </Main>
      )}

      {page === "workspace" && (
        <>
          <section className="agency-portal-workspace">
            {workspaceName || preview ? <p className="agency-portal-workspace-name">{workspaceName ?? "Example workspace"}</p> : null}
            <h1>{design.homeHeadline || "Workspace"}</h1>
            {design.homeMessage ? <p>{design.homeMessage}</p> : null}
          </section>
          {children}
        </>
      )}
    </div>
  );
}

export function PortalWorkspaceHero({ design, workspaceName }: { design: PortalDesign; workspaceName: string }) {
  const colours = {
    "--portal-primary": /^#[a-f\d]{6}$/i.test(design.primaryColor) ? design.primaryColor : "#0f766e",
    "--portal-secondary": /^#[a-f\d]{6}$/i.test(design.secondaryColor) ? design.secondaryColor : "#e0f2f1",
  } as CSSProperties;
  return (
    <section className="agency-portal-workspace" style={colours}>
      <p className="agency-portal-workspace-name">{workspaceName}</p>
      <h1>{design.homeHeadline || workspaceName}</h1>
      {design.homeMessage ? <p>{design.homeMessage}</p> : null}
    </section>
  );
}
