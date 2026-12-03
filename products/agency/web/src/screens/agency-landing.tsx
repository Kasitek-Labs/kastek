import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Palette,
  Users,
} from "lucide-react";
import Link from "@/lib/link";
import "@/styles/marketing.css";
export default function AgencyLandingScreen() {
  return (
    <div className="marketing">
      <nav className="marketing-nav">
        <Link href="/" className="marketing-brand">
          kasitek<span>/ agency</span>
        </Link>
        <div>
          <a href="#possibilities">Explore</a>
          <Link href="/login">
            Sign in
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </nav>
      <main>
        <section className="marketing-hero">
          <p className="marketing-kicker">Your agency. Your brand.</p>
          <h1>
            Make room for
            <br />
            your next <em>chapter.</em>
          </h1>
          <p className="marketing-intro">
            Create a white-label workspace for your agency. Bring your brand,
            your team and your clients together.
          </p>
          <div className="marketing-actions">
            <Link href="/register" className="marketing-cta">
              Create your agency
              <ArrowRight size={18} />
            </Link>
            <a href="#possibilities" className="marketing-secondary">
              See how it works
            </a>
          </div>
          <p className="marketing-footnote">
            Start with a workspace. Set up your branding and invite the people
            you work with.
          </p>
        </section>
        <section id="possibilities" className="marketing-possibilities">
          <div className="marketing-section-head">
            <p className="marketing-kicker">A workspace that belongs to you</p>
            <h2>
              From your first client
              <br />
              to the team behind it.
            </h2>
          </div>
          <div className="marketing-cards">
            <article>
              <Building2 />
              <h3>Your clients</h3>
              <p>
                Create and manage separate client workspaces from one agency account.
                Keep each client's workspace and data separate.
              </p>
            </article>
            <article>
              <Palette />
              <h3>Your identity</h3>
              <p>
                Choose the client's name, logo and colours. Give their customers a
                portal that reflects their brand.
              </p>
            </article>
            <article>
              <Users />
              <h3>Your people</h3>
              <p>
                Invite teammates with the right access. Add clients and give each
                one their own workspace.
              </p>
            </article>
          </div>
        </section>
        <section
          className="marketing-product"
          aria-labelledby="product-preview-title"
        >
          <p className="marketing-kicker">Inside your workspace</p>
          <h2 id="product-preview-title">
            Set it up.
            <br />
            Make it yours.
          </h2>
          <p className="marketing-product-intro">
            Create a client, shape its branding and manage your team and its
            customers. You can return to each client whenever you need.
          </p>
          <figure className="marketing-preview">
            <img
              src="/images/product/agency-preview.png"
              width={1280}
              height={800}
              loading="lazy"
              decoding="async"
              alt="Agency client settings showing the client setup checklist and branding controls."
            />
            <figcaption>
              Local development screenshot of Agency client setup and
              branding.
            </figcaption>
          </figure>
        </section>
        <section className="marketing-closing">
          <h2>
            Your next chapter
            <br />
            starts here.
          </h2>
          <Link href="/register" className="marketing-cta">
            Create your account
            <ArrowRight size={18} />
          </Link>
        </section>
      </main>
      <footer>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <Link href="/login">
          Open your workspace
          <ArrowUpRight size={14} />
        </Link>
      </footer>
    </div>
  );
}
