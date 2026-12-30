import { Icon } from "@kasitek-labs/ui/icons";
import { brandInitials } from "./providerConnections";
import linearIcon from "./tool-icons/linear.svg?raw";
import notionIcon from "./tool-icons/notion.svg?raw";
import sentryIcon from "./tool-icons/sentry.svg?raw";
import atlassianIcon from "./tool-icons/atlassian.svg?raw";
import stripeIcon from "./tool-icons/stripe.svg?raw";
import githubIcon from "./tool-icons/github.svg?raw";
import slackIcon from "./tool-icons/slack.svg?raw";
import googleDriveIcon from "./tool-icons/google-drive.svg?raw";
import googleIcon from "./tool-icons/google.svg?raw";
import gmailIcon from "./tool-icons/gmail.svg?raw";
import googleCalendarIcon from "./tool-icons/google-calendar.svg?raw";
import asanaIcon from "./tool-icons/asana.svg?raw";
import vercelIcon from "./tool-icons/vercel.svg?raw";
import cloudflareIcon from "./tool-icons/cloudflare.svg?raw";
import neonIcon from "./tool-icons/neon.svg?raw";
import posthogIcon from "./tool-icons/posthog.svg?raw";
import gitlabIcon from "./tool-icons/gitlab.svg?raw";
import datadogIcon from "./tool-icons/datadog.svg?raw";
import hubspotIcon from "./tool-icons/hubspot.svg?raw";
import paypalIcon from "./tool-icons/paypal.svg?raw";
import clickupIcon from "./tool-icons/clickup.svg?raw";
import mondayIcon from "./tool-icons/monday.svg?raw";
import airtableIcon from "./tool-icons/airtable.svg?raw";
import boxIcon from "./tool-icons/box.svg?raw";
import zapierIcon from "./tool-icons/zapier.svg?raw";

// Brand tints for single-color marks that need an explicit hue.
const TOOL_ICON_TINTS: Record<string, string> = {
  linear: "#5e6ad2",
  stripe: "#635bff",
  hubspot: "#ff7a59",
  box: "#0061d5",
  "custom-mcp": "var(--kt-accent)",
  http: "var(--kt-info)",
};

// Brand marks: full-color Logos (Iconify) where available, simple-icons monochrome fallbacks otherwise.
const RAW_TOOL_ICONS: Record<string, string> = {
  linear: linearIcon,
  notion: notionIcon,
  sentry: sentryIcon,
  atlassian: atlassianIcon,
  stripe: stripeIcon,
  github: githubIcon,
  slack: slackIcon,
  google: googleIcon,
  "google-drive": googleDriveIcon,
  gmail: gmailIcon,
  "google-calendar": googleCalendarIcon,
  asana: asanaIcon,
  vercel: vercelIcon,
  cloudflare: cloudflareIcon,
  neon: neonIcon,
  posthog: posthogIcon,
  gitlab: gitlabIcon,
  datadog: datadogIcon,
  hubspot: hubspotIcon,
  paypal: paypalIcon,
  clickup: clickupIcon,
  monday: mondayIcon,
  airtable: airtableIcon,
  box: boxIcon,
  zapier: zapierIcon,
};

export function ToolIcon({
  id,
  name,
  iconData,
  size = 20,
}: {
  id?: string | null;
  name?: string;
  iconData?: string | null;
  size?: number;
}) {
  if (iconData) {
    return (
      <span className="tool-icon" aria-hidden="true" style={{ width: size, height: size }}>
        <img src={iconData} alt="" />
      </span>
    );
  }
  const raw = id ? RAW_TOOL_ICONS[id] : undefined;
  if (raw) {
    const tint = id ? TOOL_ICON_TINTS[id] : undefined;
    return (
      <span
        className="tool-icon"
        aria-hidden="true"
        style={{ width: size, height: size, ...(tint ? { color: tint } : null) }}
        dangerouslySetInnerHTML={{ __html: raw }}
      />
    );
  }
  if (id === "http") {
    return (
      <span
        className="tool-icon"
        aria-hidden="true"
        style={{ width: size, height: size, color: TOOL_ICON_TINTS.http }}
      >
        <Icon name="Globe" size={Math.round(size * 0.85)} strokeWidth={1.8} />
      </span>
    );
  }
  if (id === "custom-mcp" || !name) {
    return (
      <span
        className="tool-icon"
        aria-hidden="true"
        style={{ width: size, height: size, color: TOOL_ICON_TINTS["custom-mcp"] }}
      >
        <Icon name="Plug" size={Math.round(size * 0.85)} strokeWidth={1.8} />
      </span>
    );
  }
  return (
    <span
      className="tool-icon tool-icon-fallback"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.45)) }}
    >
      {brandInitials(name)}
    </span>
  );
}
