import { cn } from "@kasitek-labs/ui/utils";

import type { BrandKey } from "@/shared/components/brand-icon";
import { BrandIcon } from "@/shared/components/brand-icon";
import type { ConversationChannel } from "@/shared/data/types";
import { getInitials } from "@/shared/lib/format";
import { Mail } from "@/shared/icons";

export const channelMeta: Record<
  ConversationChannel,
  { label: string; brand?: BrandKey }
> = {
  whatsapp: { label: "WhatsApp", brand: "whatsapp" },
  email: { label: "Email" },
  instagram: { label: "Instagram", brand: "instagram" },
  facebook: { label: "Messenger", brand: "messenger" },
  sms: { label: "SMS", brand: "sms" },
};

/** Gmail is only shown when the connected account is actually Gmail. */
export function channelLabel(channel: ConversationChannel, provider?: BrandKey) {
  if (channel === "email" && provider === "gmail") return "Gmail";
  return channelMeta[channel].label;
}

const allBrands: BrandKey[] = ["whatsapp", "gmail", "instagram", "messenger"];

export function ChannelIcon({
  channel,
  provider,
  className,
}: {
  channel: ConversationChannel | "all";
  provider?: BrandKey;
  className?: string;
}) {
  if (channel === "all") {
    return (
      <span
        aria-hidden="true"
        className={cn("lab-brand-stack", className)}
      >
        {allBrands.map((brand) => (
          <BrandIcon key={brand} brand={brand} />
        ))}
      </span>
    );
  }

  if (channel === "email") {
    return provider === "gmail" ? (
      <BrandIcon brand="gmail" className={cn("lab-channel-icon", className)} />
    ) : (
      <Mail className={cn("lab-channel-icon", className)} />
    );
  }

  return (
    <BrandIcon
      brand={channelMeta[channel].brand!}
      className={cn("lab-channel-icon", className)}
    />
  );
}

export function ConversationAvatar({
  name,
  tone,
  channel,
  provider,
  online,
  size = "md",
}: {
  name: string;
  tone: string;
  channel?: ConversationChannel;
  provider?: BrandKey;
  online?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={cn("lab-inbox-avatar", `is-${size}`)} data-tone={tone}>
      {getInitials(name)}
      {channel ? (
        <span className="lab-inbox-avatar-channel">
          <ChannelIcon channel={channel} provider={provider} />
        </span>
      ) : null}
      {online ? <span className="lab-online-dot" aria-label="Online" /> : null}
    </span>
  );
}
