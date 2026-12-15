import { useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import { UpgradeScreen, type SharedPlan } from "@kasitek-labs/ui/screens/billing";

/**
 * Lab Upgrade adapter (Plan 03 C12): fixture plans mapped onto the
 * shared @kasitek-labs/ui UpgradeScreen. Choosing a plan is simulated
 * locally (toast only — no billing transactions in Demo).
 */
export function UpgradePage() {
  const navigate = useNavigate();

  const plans: SharedPlan[] = [
    {
      key: "starter",
      name: "Starter",
      description: "For a small team getting started.",
      priceByPeriod: { monthly: "R0", annual: "R0" },
      features: ["1 workspace", "1,000 contacts", "2 team members", "Campaigns and inbox"],
    },
    {
      key: "growth",
      name: "Growth",
      description: "For a team running marketing and support together.",
      priceByPeriod: { monthly: "R499", annual: "R4,990" },
      features: ["3 workspaces", "10,000 contacts", "5 team members", "Analytics and agents", "Priority support"],
      current: true,
    },
    {
      key: "scale",
      name: "Scale",
      description: "For larger teams and client portfolios.",
      priceByPeriod: { monthly: "R1,299", annual: "R12,990" },
      features: ["Unlimited workspaces", "50,000 contacts", "15 team members", "Advanced reporting", "Dedicated support"],
    },
  ];

  return (
    <UpgradeScreen
      title="Upgrade"
      description="Choose the plan that fits this workspace."
      plans={plans}
      periods={[
        { value: "monthly", label: "Monthly" },
        { value: "annual", label: "Annual" },
      ]}
      periodHint="Annual billing includes two months free."
      headerActions={
        <Button variant="outline" onClick={() => navigate("/workspace/settings?section=billing")}>
          Billing
        </Button>
      }
      onNavigateItem={(href) => navigate(href)}
    />
  );
}
