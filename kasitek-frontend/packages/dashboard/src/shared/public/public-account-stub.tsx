import { Link, useNavigate, useSearchParams } from "react-router";

import type { ProductId } from "@/shared/data/types";
import { usePageTitle } from "@/shared/lib/use-page-title";
import { getPlan } from "@/shared/simulation/catalog";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { useDemoStore } from "@/shared/store/demo-store";
import styles from "./public-account-stub.module.css";

const COPY: Record<ProductId, { brand: string; label: string; home: string; dashboard: string }> = {
  growth: {
    brand: "growth",
    label: "Growth",
    home: "/growth",
    dashboard: "/growth/campaigns",
  },
  agency: {
    brand: "agency",
    label: "Agency",
    home: "/agency",
    dashboard: "/agency/overview",
  },
};

export function PublicAccountStub({
  product,
  mode,
}: {
  product: ProductId;
  mode: "login" | "signup";
}) {
  const copy = COPY[product];
  const [searchParams] = useSearchParams();
  const { enterDemo } = useDemoStore();
  const navigate = useNavigate();

  const planId = mode === "signup" ? searchParams.get("plan") : null;
  const cadenceParam = searchParams.get("cadence");
  const selectedPlan = planId ? getPlan(product, planId) : undefined;
  const cadenceLabel =
    cadenceParam === "annual" ? "Annual" : cadenceParam === "monthly" ? "Monthly" : null;

  usePageTitle(
    `${mode === "login" ? "Sign in" : "Create account"} | KasiTek ${copy.label}`,
  );

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <Link to={copy.home} className={styles.brand} aria-label={`KasiTek ${copy.label} home`}>
          kasitek<span>/ {copy.brand}</span>
        </Link>
        <Link to={copy.home} className={styles.back}>
          Back to {copy.label}
        </Link>
      </header>
      <main className={styles.main}>
        <div className={styles.card}>
          <img src="/logo.png" alt="" width={36} height={36} className={styles.logo} />
          <h1>{mode === "login" ? "Sign in" : "Create your account"}</h1>
          <p className={styles.body}>Use the seeded demo to explore {copy.label} for now.</p>
          {selectedPlan ? (
            <p className={styles.offer}>
              Selected offer: {selectedPlan.name}
              {cadenceLabel && hasBillingCadence(selectedPlan) ? ` · ${cadenceLabel}` : ""}
            </p>
          ) : null}
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              enterDemo();
              navigate(copy.dashboard);
            }}
          >
            Try demo
          </button>
          <p className={styles.switch}>
            {mode === "login" ? (
              <Link to={`/${product}/signup`}>Create account</Link>
            ) : (
              <Link to={`/${product}/login`}>Sign in</Link>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
