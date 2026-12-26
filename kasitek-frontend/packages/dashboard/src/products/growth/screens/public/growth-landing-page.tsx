import { ArrowRight, ArrowUpRight, Bot, Megaphone, MessageSquare } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";

import { useRealAuth } from "@/shared/auth/real-auth";
import { usePageTitle } from "@/shared/lib/use-page-title";
import { DOCS_URL, PUBLIC_SITE_URL, demoAppUrl } from "@/shared/public/public-routes";
import { useDemoStore } from "@/shared/store/demo-store";
import styles from "./growth-landing-page.module.css";

const PREVIEWS = [
  {
    title: "Campaigns",
    src: "/images/public/growth-campaigns.jpg",
    alt: "Ripple campaigns workspace showing planned and completed campaigns.",
  },
  {
    title: "Content",
    src: "/images/public/growth-content.jpg",
    alt: "Ripple content workspace showing scheduled posts and editorial review.",
  },
  {
    title: "Inbox",
    src: "/images/public/growth-inbox.jpg",
    alt: "Ripple inbox showing customer conversations across channels.",
  },
  {
    title: "Calendar",
    src: "/images/public/growth-calendar.jpg",
    alt: "Ripple calendar showing bookings and scheduled work for the week.",
  },
];

function GrowthLandingPage() {
  const { enterDemo } = useDemoStore();
  const realAuth = useRealAuth();
  const navigate = useNavigate();
  usePageTitle("Ripple by KasiTek — Marketing and customer management");

  return (
    <div className={`${styles.landing} kt-public-theme`}>
      <header className={styles.nav}>
        <Link to="/growth" className={styles.brand} aria-label="Ripple home">
          <img src="/ripple/svg/ripple-horizontal-on-light.svg" alt="Ripple" />
          <small>by KasiTek</small>
        </Link>
        <nav aria-label="Public navigation">
          <Link to="/growth/pricing">Pricing</Link>
          <Link to="/growth/login">
            Sign in
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="growth-heading">
          <h1 id="growth-heading">
            Stay close to
            <br />
            your customers.
          </h1>
          <p className={styles.intro}>
            Manage customer conversations, campaigns, content and bookings in one workspace.
          </p>
          <div className={styles.actions}>
            <Link to="/growth/signup" className={styles.cta}>
              Get started
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            {realAuth.mode === "real" ? (
              <a className={styles.tryDemo} href={demoAppUrl("/")}>
                Try demo
              </a>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className={`${styles.tryDemo} inline-block h-auto rounded-none p-0 align-baseline font-normal hover:bg-transparent`}
                onClick={() => {
                  enterDemo();
                  navigate("/growth/campaigns");
                }}
              >
                Try demo
              </Button>
            )}
          </div>
        </section>

        <section className={styles.possibilities} aria-labelledby="workspace-heading">
          <div className={styles.sectionHead}>
            <h2 id="workspace-heading">Plan campaigns and manage replies</h2>
          </div>
          <div className={styles.cards}>
            <article>
              <MessageSquare aria-hidden="true" />
              <h3>Talk to your customers</h3>
              <p>Manage conversations in your inbox and keep track of bookings.</p>
            </article>
            <article>
              <Megaphone aria-hidden="true" />
              <h3>Plan your next campaign</h3>
              <p>Create content, organise campaigns and review your work before it goes out.</p>
            </article>
            <article>
              <Bot aria-hidden="true" />
              <h3>Schedule content</h3>
              <p>
                See upcoming posts and bookings on your calendar.
              </p>
            </article>
          </div>
        </section>

        <section className={styles.product} aria-labelledby="inside-heading">
          <div className={styles.sectionHead}>
            <h2 id="inside-heading">Ripple in action</h2>
          </div>
          <div className={styles.previews}>
            {PREVIEWS.map((preview) => (
              <figure className={styles.preview} key={preview.title}>
                <img
                  src={preview.src}
                  width={1280}
                  height={800}
                  loading="lazy"
                  decoding="async"
                  alt={preview.alt}
                />
                <figcaption>{preview.title}</figcaption>
              </figure>
            ))}
          </div>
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
          <a href={`${DOCS_URL}/ripple/`}>Docs</a>
          <Link to="/growth/pricing">Pricing</Link>
          <a href={`${PUBLIC_SITE_URL}/demo`}>Book a demo</a>
          <a href={`${PUBLIC_SITE_URL}/privacy-policy`}>Privacy</a>
          <a href={`${PUBLIC_SITE_URL}/terms`}>Terms</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </nav>
      </footer>
    </div>
  );
}

export function GrowthEntryPage() {
  const { session } = useDemoStore();
  const realAuth = useRealAuth();
  if (realAuth.mode === "real" && realAuth.loading) return null;
  if (session.status === "signed-in") return <Navigate to="/growth/campaigns" replace />;
  return <GrowthLandingPage />;
}
