import { cn } from "@kasitek-labs/ui/utils";

export type BrandKey =
  | "whatsapp"
  | "gmail"
  | "instagram"
  | "messenger"
  | "sms"
  | "facebook"
  | "google"
  | "google-calendar"
  | "stripe"
  | "tiktok";

export const BRAND_LABEL: Record<BrandKey, string> = {
  whatsapp: "WhatsApp",
  gmail: "Gmail",
  instagram: "Instagram",
  messenger: "Messenger",
  sms: "SMS",
  facebook: "Facebook",
  google: "Google",
  "google-calendar": "Google Calendar",
  stripe: "Stripe",
  tiktok: "TikTok",
};

const brandAssets: Record<BrandKey, string> = {
  whatsapp: "/brand-icons/whatsapp.svg",
  gmail: "/brand-icons/gmail.svg",
  instagram: "/brand-icons/instagram.svg",
  messenger: "/brand-icons/messenger.svg",
  sms: "/brand-icons/sms.svg",
  facebook: "/brand-icons/facebook.svg",
  google: "/brand-icons/google.svg",
  "google-calendar": "/brand-icons/google-calendar.svg",
  stripe: "/brand-icons/stripe.svg",
  tiktok: "/brand-icons/tiktok.svg",
};

export function BrandIcon({
  brand,
  className,
  alt = "",
}: {
  brand: BrandKey;
  className?: string;
  alt?: string;
}) {
  return (
    <img
      src={brandAssets[brand]}
      alt={alt}
      draggable={false}
      data-brand={brand}
      className={cn("lab-brand-icon", className)}
    />
  );
}
