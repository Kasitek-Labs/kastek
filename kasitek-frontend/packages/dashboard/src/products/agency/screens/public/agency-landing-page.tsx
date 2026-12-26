import { ArrowRight, ArrowUpRight, Building2, Palette, Users } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";

import { useRealAuth } from "@/shared/auth/real-auth";
import { usePageTitle } from "@/shared/lib/use-page-title";
import { DOCS_URL, PUBLIC_SITE_URL, demoAppUrl } from "@/shared/public/public-routes";
import { useDemoStore } from "@/shared/store/demo-store";
import styles from "./agency-landing-page.module.css";

function AgencyLandingPage() {
  const { enterDemo } = useDemoStore();
  const realAuth = useRealAuth();
  const navigate = useNavigate();
  usePageTitle("Vessel by KasiTek — Client workspaces");

  return (
    <div className={`${styles.page} kt-public-theme`}>
      <nav className={styles.nav}>
        <Link to="/agency" className={styles.brand} aria-label="Vessel home">
          <img src="/vessel/svg/vessel-horizontal-on-light.svg" alt="Vessel" />
          <small>by KasiTek</small>
        </Link>
        <div>
          <a href="#possibilities">Explore</a>
          <Link to="/agency/pricing">Pricing</Link>
          <Link to="/agency/login">
            Sign in
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </nav>
      <main>
        <section className={styles.hero} aria-labelledby="agency-heading">
          <h1 id="agency-heading">
            A workspace for
            <br />
            <em>each client.</em>
          </h1>
          <p className={styles.intro}>
            Manage client campaigns and collect approvals under your own brand.
          </p>
          <div className={styles.actions}>
            <Link to="/agency/signup" className={styles.cta}>
              Create your agency
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <a href="#possibilities" className={styles.secondary}>
              See how it works
            </a>
            {realAuth.mode === "real" ? (
              <a className={styles.secondaryButton} href={demoAppUrl("/")}>
                Try demo
              </a>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className={`${styles.secondaryButton} inline-block h-auto rounded-none p-0 align-baseline font-normal hover:bg-transparent`}
                onClick={() => {
                  enterDemo();
                  navigate("/agency/overview");
                }}
              >
                Try demo
              </Button>
            )}
          </div>
        </section>
        <section id="possibilities" className={styles.possibilities}>
          <div className={styles.sectionHead}>
            <h2>
              Client access and branding
            </h2>
          </div>
          <div className={styles.cards}>
            <article>
              <Building2 aria-hidden="true" />
              <h3>Your clients</h3>
              <p>
                Switch clients without mixing their contacts or campaigns.
              </p>
            </article>
            <article>
              <Palette aria-hidden="true" />
              <h3>Client branding</h3>
              <p>
                Choose the client's name, logo and colours. Give their customers a portal that
                reflects their brand.
              </p>
            </article>
            <article>
              <Users aria-hidden="true" />
              <h3>Team access</h3>
              <p>
                Choose who can edit work and who can approve it.
              </p>
            </article>
          </div>
        </section>
        <section className={styles.product} aria-labelledby="product-preview-title">
          <h2 id="product-preview-title">
            Client settings
          </h2>
          <figure className={styles.preview}>
            <img
              src="/images/product/agency-preview.jpg"
              width={1270}
              height={714}
              loading="lazy"
              decoding="async"
              alt="Vessel client settings showing the client setup checklist and branding controls."
            />
          </figure>
        </section>
        <section className={styles.closing}>
          <h2>
            Set up your agency
          </h2>
          <Link to="/agency/signup" className={styles.cta}>
            Create your account
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <nav aria-label="Public site links">
          <a href={PUBLIC_SITE_URL}>
            KasiTek Labs
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <a href={`${PUBLIC_SITE_URL}/about`}>About</a>
          <a href={`${DOCS_URL}/vessel/`}>Docs</a>
          <Link to="/agency/pricing">Pricing</Link>
          <a href={`${PUBLIC_SITE_URL}/privacy-policy`}>Privacy</a>
          <a href={`${PUBLIC_SITE_URL}/terms`}>Terms</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </nav>
      </footer>
    </div>
  );
}

export function AgencyEntryPage() {
  const { session } = useDemoStore();
  const realAuth = useRealAuth();
  if (realAuth.mode === "real" && realAuth.loading) return null;
  if (session.status === "signed-in") return <Navigate to="/agency/overview" replace />;
  return <AgencyLandingPage />;
}
