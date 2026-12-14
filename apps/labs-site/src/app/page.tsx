import type { Metadata } from "next";
import { LabsLanding } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "KasiTek Labs | Applied AI Lab",
  description:
    "We build AI agents, business software and the open-source tools that power them.",
  openGraph: {
    title: "KasiTek Labs | Applied AI Lab",
    description:
      "We build AI agents, business software and the open-source tools that power them.",
    type: "website",
  },
};

export default function LabsLandingPage() {
  return <LabsLanding />;
}
