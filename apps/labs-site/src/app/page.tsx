import type { Metadata } from "next";
import { LabsLanding } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "KasiTek Labs | Applied AI Lab",
  description:
    "Nexus, Ripple, Vessel and Spectra: dependable software products, intelligent agents and open-source infrastructure.",
  openGraph: {
    title: "KasiTek Labs | Applied AI Lab",
    description:
      "Nexus, Ripple, Vessel and Spectra: dependable software products, intelligent agents and open-source infrastructure.",
    type: "website",
  },
};

export default function LabsLandingPage() {
  return <LabsLanding />;
}
