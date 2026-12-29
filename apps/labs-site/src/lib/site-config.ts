export const productUrls = {
  growth: "https://app.kasitek.co.za",
  agency: "https://portal.kasitek.co.za",
} as const;

export const appUrl = productUrls.growth;

export const contactEmail =
  process.env.NEXT_PUBLIC_KASITEK_CONTACT_EMAIL ?? "hello@kasitek.co.za";
