import { mountDashboard } from "@kasitek-labs/dashboard/mount";
import AgencyLandingScreen from "./screens/agency-landing";

mountDashboard(document.getElementById("root"), "agency", {
  agencyLanding: <AgencyLandingScreen />,
  landingAtRoot: true,
});
