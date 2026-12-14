import type { Metadata } from "next";
import { PlaygroundSection } from "@/components/landing/playground-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import "@/components/landing/styles/index.css";

export const metadata: Metadata = {
  title: "Agents Playground | KasiTek Labs",
  description: "Explore sample agent conversations, sources, customer support and bookings.",
};

export default function PlaygroundPage() {
  return (
    <main className="labs-landing playground-page" id="top">
      <a className="skip-link" href="#playground">Skip to playground</a>
      <SiteHeader />
      <PlaygroundSection />
      <SiteFooter />
    </main>
  );
}
