import type { Metadata } from "next";
import { LabsLanding } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "KasiTek Labs | AI systems for real-world work",
  description:
    "We build software products, AI agents and open-source infrastructure.",
  openGraph: {
    title: "KasiTek Labs | AI systems for real-world work",
    description:
      "We build software products, AI agents and open-source infrastructure.",
    type: "website",
  },
};

export default function LabsLandingPage() {
  return <LabsLanding />;
}
