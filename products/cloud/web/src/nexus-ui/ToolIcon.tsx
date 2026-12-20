import { Globe, Plug } from "lucide-react";
import { brandInitials } from "./providerConnections";
import linearIcon from "./tool-icons/linear.svg?raw";
import notionIcon from "./tool-icons/notion.svg?raw";
import sentryIcon from "./tool-icons/sentry.svg?raw";
import atlassianIcon from "./tool-icons/atlassian.svg?raw";
import stripeIcon from "./tool-icons/stripe.svg?raw";
import githubIcon from "./tool-icons/github.svg?raw";
import slackIcon from "./tool-icons/slack.svg?raw";
import googleDriveIcon from "./tool-icons/google-drive.svg?raw";
import gmailIcon from "./tool-icons/gmail.svg?raw";
import googleCalendarIcon from "./tool-icons/google-calendar.svg?raw";
import asanaIcon from "./tool-icons/asana.svg?raw";

// Brand marks from simple-icons (CC0).
const RAW_TOOL_ICONS: Record<string, string> = {
  linear: linearIcon,
  notion: notionIcon,
  sentry: sentryIcon,
  atlassian: atlassianIcon,
  stripe: stripeIcon,
  github: githubIcon,
  slack: slackIcon,
  "google-drive": googleDriveIcon,
  gmail: gmailIcon,
  "google-calendar": googleCalendarIcon,
  asana: asanaIcon,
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
    return (
      <span
        className="tool-icon"
        aria-hidden="true"
        style={{ width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: raw }}
      />
    );
  }
  if (id === "http") {
    return (
      <span className="tool-icon" aria-hidden="true" style={{ width: size, height: size }}>
        <Globe size={Math.round(size * 0.85)} strokeWidth={1.8} />
      </span>
    );
  }
  if (id === "custom-mcp" || !name) {
    return (
      <span className="tool-icon" aria-hidden="true" style={{ width: size, height: size }}>
        <Plug size={Math.round(size * 0.85)} strokeWidth={1.8} />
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
