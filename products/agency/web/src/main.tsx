import { mountDashboard } from "@kasitek/product-lab/mount";
import AgencyLandingScreen from "./screens/agency-landing";

mountDashboard(document.getElementById("root"), "agency", {
  agencyLanding: <AgencyLandingScreen />,
  landingAtRoot: true,
});
