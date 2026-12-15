import { useNavigate } from "react-router";
import WhatsappOnboardingResultCard from "@/components/dashboard/settings/whatsapp-onboarding-result-card";
import { ConnectionWizardShell } from "@kasitek-labs/ui/screens/connections";
import "@kasitek-labs/ui/page.css";

export function meta() { return [{ title: "WhatsApp Onboarding | KasiTek" }, { name: "robots", content: "noindex, nofollow" }]; }

/**
 * WhatsApp onboarding result (Plan 03 C8): shared ConnectionWizardShell
 * chrome (same wizard shell family the Lab connect flows use) around
 * the existing result card, which reads the OAuth outcome itself.
 */
export default function ConnectionsWhatsappOnboardingResultPage() {
  const navigate = useNavigate();
  return (
    <ConnectionWizardShell
      title="WhatsApp onboarding"
      description="Meta Embedded Signup outcome for this workspace number."
      steps={[
        { id: "connect", label: "Connect" },
        { id: "verify", label: "Verify" },
        { id: "finish", label: "Finish" },
      ]}
      activeStep="finish"
      backHref="/connections"
      backLabel="Connections"
      onNavigateItem={(href) => navigate(href)}
    >
      <WhatsappOnboardingResultCard />
    </ConnectionWizardShell>
  );
}
