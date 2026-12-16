import { ArrowRight, ArrowUpRight, Building2, Palette, Users } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router";

import { usePageTitle } from "@/shared/lib/use-page-title";
import { useDemoStore } from "@/shared/store/demo-store";
import styles from "./agency-landing-page.module.css";

function AgencyLandingPage() {
  const { enterDemo } = useDemoStore();
  const navigate = useNavigate();
  usePageTitle("Agency | KasiTek");

  return (
    <div className={styles.page}>
      <nav className={styles.nav}>
        <Link to="/agency" className={styles.brand} aria-label="KasiTek Agency home">
          kasitek<span>/ agency</span>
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
          <p className={styles.kicker}>Your agency. Your brand.</p>
          <h1 id="agency-heading">
            Make room for
            <br />
            your next <em>chapter.</em>
          </h1>
          <p className={styles.intro}>
            Create a white-label workspace for your agency. Bring your brand, your team and your
            clients together.
          </p>
          <div className={styles.actions}>
            <Link to="/agency/signup" className={styles.cta}>
              Create your agency
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <a href="#possibilities" className={styles.secondary}>
              See how it works
            </a>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                enterDemo();
                navigate("/agency/overview");
              }}
            >
              Try demo
            </button>
          </div>
          <p className={styles.footnote}>
            Start with a workspace. Set up your branding and invite the people you work with.
          </p>
        </section>
        <section id="possibilities" className={styles.possibilities}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>A workspace that belongs to you</p>
            <h2>
              From your first client
              <br />
              to the team behind it.
            </h2>
          </div>
          <div className={styles.cards}>
            <article>
              <Building2 aria-hidden="true" />
              <h3>Your clients</h3>
              <p>
                Create and manage separate client workspaces from one agency account. Keep each
                client's workspace and data separate.
              </p>
            </article>
            <article>
              <Palette aria-hidden="true" />
              <h3>Your identity</h3>
              <p>
                Choose the client's name, logo and colours. Give their customers a portal that
                reflects their brand.
              </p>
            </article>
            <article>
              <Users aria-hidden="true" />
              <h3>Your people</h3>
              <p>
                Invite teammates with the right access. Add clients and give each one their own
                workspace.
              </p>
            </article>
          </div>
        </section>
        <section className={styles.product} aria-labelledby="product-preview-title">
          <p className={styles.kicker}>Inside your workspace</p>
          <h2 id="product-preview-title">
            Set it up.
            <br />
            Make it yours.
          </h2>
          <p className={styles.productIntro}>
            Create a client, shape its branding and manage your team and its customers. You can
            return to each client whenever you need.
          </p>
          <figure className={styles.preview}>
            <img
              src="/images/product/agency-preview.jpg"
              width={1270}
              height={714}
              loading="lazy"
              decoding="async"
              alt="Agency client settings showing the client setup checklist and branding controls."
            />
            <figcaption>
              Local development screenshot of Agency client setup and branding.
            </figcaption>
          </figure>
        </section>
        <section className={styles.closing}>
          <h2>
            Your next chapter
            <br />
            starts here.
          </h2>
          <Link to="/agency/signup" className={styles.cta}>
            Create your account
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <Link to="/agency/login">
          Open your workspace
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </footer>
    </div>
  );
}

export function AgencyEntryPage() {
  const { session } = useDemoStore();
  if (session.status === "signed-in") return <Navigate to="/agency/overview" replace />;
  return <AgencyLandingPage />;
}
