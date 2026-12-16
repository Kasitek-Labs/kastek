import { ArrowRight } from "lucide-react";
import { Link, useNavigate } from "react-router";

import { usePageTitle } from "@/shared/lib/use-page-title";
import { isDemoLabMode } from "@/shared/lab-mode";
import { accessibleWorkspacesForAccount } from "@/shared/simulation/actions";
import { PUBLIC_SITE_URL } from "@/shared/public/public-routes";
import { useDemoStore } from "@/shared/store/demo-store";
import styles from "./demo-chooser-page.module.css";

const PRODUCTS = [
  {
    id: "growth",
    name: "Growth",
    blurb: "Marketing and customer workspace.",
    home: "/growth/campaigns",
    preview: "/images/public/growth-preview.jpg",
    alt: "Growth campaigns workspace preview.",
  },
  {
    id: "agency",
    name: "Agency",
    blurb: "Partner and client workspaces.",
    home: "/agency/overview",
    preview: "/images/product/agency-preview.jpg",
    alt: "Agency client workspace preview.",
  },
] as const;

export function DemoChooserPage() {
  const store = useDemoStore();
  const { session, enterDemo, signOut, account, sim } = store;
  const navigate = useNavigate();
  const labMode = isDemoLabMode("demo");
  usePageTitle("Demo | KasiTek");

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <Link to="/" className={styles.brand} aria-label="KasiTek Demo home">
          kasitek<span>/ demo</span>
        </Link>
        <nav aria-label="Public navigation">
          <Link to="/growth/pricing">Growth pricing</Link>
          <Link to="/agency/pricing">Agency pricing</Link>
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.intro} aria-labelledby="chooser-heading">
          <p className={styles.kicker}>Demo</p>
          <h1 id="chooser-heading">Choose a workspace.</h1>
          <p className={styles.lede}>
            Explore Growth or Agency with a seeded example, or try a simulated signup.
          </p>
          {labMode && session.status === "signed-in" ? (
            <button type="button" className={styles.freshButton} onClick={signOut}>
              Fresh visitor
            </button>
          ) : null}
        </section>

        <div className={styles.cards}>
          {PRODUCTS.map((product) => (
            <article key={product.id} className={styles.card} data-product={product.id}>
              <img
                className={styles.preview}
                src={product.preview}
                width={1280}
                height={800}
                alt={product.alt}
              />
              <div className={styles.cardBody}>
                <div className={styles.cardHead}>
                  <h2>{product.name}</h2>
                  <p>{product.blurb}</p>
                </div>
                <div className={styles.actions}>
                  {session.status === "signed-in" &&
                  account &&
                  accessibleWorkspacesForAccount(sim, account.id, product.id).length > 0 ? (
                    <Link
                      to={product.home}
                      className={styles.cta}
                      aria-label={`Resume ${product.name}`}
                    >
                      Resume {product.name}
                      <ArrowRight size={18} aria-hidden="true" />
                    </Link>
                  ) : session.status === "signed-in" ? (
                    <Link
                      to={`/${product.id}/onboarding`}
                      className={styles.cta}
                      aria-label={`Set up ${product.name}`}
                    >
                      Set up {product.name}
                      <ArrowRight size={18} aria-hidden="true" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={styles.cta}
                      aria-label={`Try ${product.name} demo`}
                      onClick={() => {
                        enterDemo();
                        navigate(product.home);
                      }}
                    >
                      Try demo
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  )}
                  <Link
                    to={`/${product.id}/signup`}
                    className={styles.secondary}
                    aria-label={`Try ${product.name} signup`}
                  >
                    Try signup
                  </Link>
                  <Link
                    to={`/${product.id}/pricing`}
                    className={styles.pricingLink}
                    aria-label={`${product.name} pricing`}
                  >
                    Pricing
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>

      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <nav aria-label="Footer navigation">
          <a href={`${PUBLIC_SITE_URL}/privacy-policy`}>Privacy</a>
          <a href={`${PUBLIC_SITE_URL}/terms`}>Terms</a>
        </nav>
      </footer>
    </div>
  );
}
