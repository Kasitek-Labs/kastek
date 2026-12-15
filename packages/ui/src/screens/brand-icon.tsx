import { cn } from "../utils.js";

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

// Brand SVGs live in the shared UI package so every app (Lab, Growth,
// Agency) renders channel icons without per-app public assets.
import whatsappUrl from "./assets/brand-icons/whatsapp.svg";
import gmailUrl from "./assets/brand-icons/gmail.svg";
import instagramUrl from "./assets/brand-icons/instagram.svg";
import messengerUrl from "./assets/brand-icons/messenger.svg";
import smsUrl from "./assets/brand-icons/sms.svg";
import facebookUrl from "./assets/brand-icons/facebook.svg";
import googleUrl from "./assets/brand-icons/google.svg";
import googleCalendarUrl from "./assets/brand-icons/google-calendar.svg";
import stripeUrl from "./assets/brand-icons/stripe.svg";
import tiktokUrl from "./assets/brand-icons/tiktok.svg";

const brandAssets: Record<BrandKey, string> = {
  whatsapp: whatsappUrl,
  gmail: gmailUrl,
  instagram: instagramUrl,
  messenger: messengerUrl,
  sms: smsUrl,
  facebook: facebookUrl,
  google: googleUrl,
  "google-calendar": googleCalendarUrl,
  stripe: stripeUrl,
  tiktok: tiktokUrl,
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
