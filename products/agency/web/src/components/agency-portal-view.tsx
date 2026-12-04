import { useId, useState, type CSSProperties, type ReactNode } from "react";
import type { PortalDesign } from "@kasitek-labs/contracts/agency-portal";
import { Building2, LockKeyhole } from "lucide-react";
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
  return luminance > 0.179 ? "#111" : "#fff";
}

function portalColours(design: PortalDesign) {
  return {
    "--portal-primary": /^#[a-f\d]{6}$/i.test(design.primaryColor) ? design.primaryColor : "#0f766e",
    "--portal-button-text": readableOn(design.primaryColor),
    "--portal-secondary": /^#[a-f\d]{6}$/i.test(design.secondaryColor) ? design.secondaryColor : "#e0f2f1",
  } as CSSProperties;
}

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

function WorkspaceLinkFields({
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
        placeholder="Paste the link from your invitation"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
      <button className="agency-portal-action" type="submit" disabled={pending}>
        {pending ? "Opening…" : "Open workspace"}
      </button>
    </form>
  );
}

function PortalBrand({ design }: { design: PortalDesign }) {
  return (
    <span className="agency-portal-brand">
      {design.logoUrl ? <img src={design.logoUrl} alt="" /> : <Building2 aria-hidden="true" size={24} />}
      <span>
        <b>{design.displayName}</b>
        <small>Client portal</small>
      </span>
    </span>
  );
}

function PortalVisual({ design, variant }: { design: PortalDesign; variant: "welcome" | "sign-in" }) {
  return (
    <aside className="agency-portal-visual" data-image={Boolean(design.coverImageUrl)} data-variant={variant}>
      {design.coverImageUrl ? (
        <img src={design.coverImageUrl} alt="" />
      ) : (
        <div className="agency-portal-visual-content">
          <span className="agency-portal-visual-badge"><LockKeyhole size={13} aria-hidden="true" /> Invitation only</span>
          <span className="agency-portal-monogram" aria-hidden="true">{initials(design.displayName)}</span>
          <p className="agency-portal-visual-name">{design.displayName}</p>
          <ol className="agency-portal-visual-list">
            <li><span>01</span><b>Conversations</b><small>Customer history and replies</small></li>
            <li><span>02</span><b>Leads</b><small>Requests and follow-ups</small></li>
            <li><span>03</span><b>Reports</b><small>Activity and outcomes</small></li>
          </ol>
        </div>
      )}
      {design.coverImageUrl ? (
        <div className="agency-portal-visual-caption">
          <span>{design.displayName}</span>
          <small>Private client workspace</small>
        </div>
      ) : null}
    </aside>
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
  const showLinkForm = Boolean(onWorkspaceLink) || preview;
  const wordmark = <PortalBrand design={design} />;
  return (
    <div className="agency-portal-view" data-preview={preview || undefined} style={portalColours(design)}>
      <header className="agency-portal-header">
        {preview || page === "workspace" ? <span className="agency-portal-wordmark">{wordmark}</span> : <Link href="/portal" className="agency-portal-wordmark">{wordmark}</Link>}
        <nav className="agency-portal-nav" aria-label="Portal">
          {design.supportEmail ? <a href={`mailto:${design.supportEmail}`}>Support</a> : null}
          {page === "welcome" ? <Link className="agency-portal-nav-action" href={signInHref}>Sign in</Link> : null}
          {page === "sign-in" && !preview ? <Link href="/portal">Back to portal</Link> : null}
          {page === "workspace" ? <span>Private workspace</span> : null}
        </nav>
      </header>

      {page === "welcome" ? (
        <Main className="agency-portal-welcome" data-layout={design.layout} data-image={Boolean(design.coverImageUrl)}>
          <section className="agency-portal-copy">
            <p className="agency-portal-eyebrow">Client access</p>
            <h1>{design.headline || `Welcome to ${design.displayName}`}</h1>
            {design.welcomeMessage ? <p className="agency-portal-message">{design.welcomeMessage}</p> : null}
            {showLinkForm ? (
              <section className="agency-portal-access" aria-labelledby="portal-access-title">
                <h2 id="portal-access-title">Open your workspace</h2>
                <p>Use the workspace link from your invitation.</p>
                <WorkspaceLinkFields onContinue={onWorkspaceLink} error={workspaceError} pending={workspacePending} />
              </section>
            ) : (
              <div className="agency-portal-welcome-action">
                <Link href={signInHref} className="agency-portal-action">Sign in</Link>
                <span><LockKeyhole size={13} aria-hidden="true" /> Invitation-only access</span>
              </div>
            )}
            <div className="agency-portal-note">
              <LockKeyhole size={14} aria-hidden="true" />
              <span>Your access is limited to the workspace you were invited to.</span>
            </div>
          </section>
          <PortalVisual design={design} variant="welcome" />
        </Main>
      ) : null}

      {page === "sign-in" ? (
        <Main className="agency-portal-sign-in">
          <PortalVisual design={design} variant="sign-in" />
          <section className="agency-portal-signin-panel">
            {children ? (
              <div className="agency-portal-auth-embed">{children}</div>
            ) : (
              <div className="agency-portal-signin-card">
                <p className="agency-portal-eyebrow">Client access</p>
                <h1>Sign in</h1>
                <p>Open the workspace link from your invitation.</p>
                <WorkspaceLinkFields onContinue={onWorkspaceLink} error={workspaceError} pending={workspacePending} />
                {design.supportEmail ? <p className="agency-portal-support">Need help? <a href={`mailto:${design.supportEmail}`}>Contact {design.displayName}</a></p> : null}
              </div>
            )}
          </section>
        </Main>
      ) : null}

      {page === "workspace" ? (
        <>
          <section className="agency-portal-workspace">
            <p className="agency-portal-eyebrow">Client workspace</p>
            {workspaceName || preview ? <p className="agency-portal-workspace-name">{workspaceName ?? "Example workspace"}</p> : null}
            <h1>{design.homeHeadline || "Workspace"}</h1>
            {design.homeMessage ? <p>{design.homeMessage}</p> : null}
          </section>
          {children}
          {preview ? <div className="agency-portal-preview-grid" aria-hidden="true">
            {["Conversations", "Leads", "Reports"].map((label) => <div key={label} className="agency-portal-preview-card"><span>{label}</span><i /><i /><i /></div>)}
          </div> : null}
        </>
      ) : null}

      {page !== "workspace" ? (
        <footer className="agency-portal-footer">
          <span>{design.displayName}</span>
          <span><LockKeyhole size={12} aria-hidden="true" /> Private client portal</span>
          {design.supportEmail ? <a href={`mailto:${design.supportEmail}`}>Support</a> : null}
        </footer>
      ) : null}
    </div>
  );
}

export function PortalWorkspaceHero({ design, workspaceName }: { design: PortalDesign; workspaceName: string }) {
  return (
    <section className="agency-portal-workspace-hero" style={portalColours(design)}>
      <p className="agency-portal-eyebrow">Client workspace</p>
      <h1>{design.homeHeadline || workspaceName}</h1>
      {design.homeMessage ? <p>{design.homeMessage}</p> : null}
    </section>
  );
}
