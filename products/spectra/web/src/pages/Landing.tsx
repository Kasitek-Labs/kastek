import { Link } from "react-router-dom";
import { Brand, SpectraMark } from "../components/ui";

const steps = [
  {
    number: "01",
    title: "Start with a sample",
    body: "A new workspace arrives with an editable three-case suite and two deterministic fixture agents. Run the good one, then the intentionally broken variant — no provider key, no server setup, no Nexus account.",
  },
  {
    number: "02",
    title: "Test your own agent",
    body: "Point a target at your HTTPS JSON endpoint, map the request and reply, attach a workspace secret reference, and test it with one click before running the suite.",
  },
  {
    number: "03",
    title: "Prove every change",
    body: "Promote a completed run to baseline. Change the agent, rerun, and see which cases regressed with expected versus actual replies, grades, latency and cost.",
  },
  {
    number: "04",
    title: "Keep private data private",
    body: "Connect a self-hosted Spectra server from the browser. Catalog, runs and credentials stay on your infrastructure while the browser talks only to your server.",
  },
];

export function LandingPage() {
  return (
    <div className="landing-page">
      <header className="landing-nav">
        <Brand />
        <nav className="landing-nav-actions" aria-label="Account">
          <Link className="btn btn-ghost" to="/login">
            Sign in
          </Link>
          <Link className="btn btn-primary" to="/login">
            Open workspace
          </Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <span className="eyebrow">Agent evaluation cockpit</span>
            <h1>
              Ship agents you can <span className="hl">prove</span>.
            </h1>
            <p className="landing-lede">
              Spectra runs your test suites against the agents you build, compares every run to a saved baseline, and hands you
              case-level evidence when something regresses. Start in a managed workspace in seconds, or connect the server you
              already run.
            </p>
            <div className="landing-cta">
              <Link className="btn btn-primary btn-large" to="/login">
                Run the sample evaluation
              </Link>
              <Link className="btn btn-large" to="/servers">
                Connect a self-hosted server
              </Link>
            </div>
            <ul className="landing-facts">
              <li>No provider key needed for the sample</li>
              <li>HTTP JSON targets with SSRF-safe execution</li>
              <li>Baselines, regressions and private evidence</li>
            </ul>
          </div>
          <div className="landing-hero-art" aria-hidden="true">
            <div className="hero-card">
              <div className="hero-card-head">
                <SpectraMark size={22} />
                <span>Sample: support replies</span>
                <span className="status-pill status-completed">completed</span>
              </div>
              <div className="hero-row">
                <span>greeting</span>
                <span className="grade pass">passed</span>
              </div>
              <div className="hero-row hero-row-regressed">
                <span>refund-window</span>
                <span className="grade fail">regressed</span>
              </div>
              <div className="hero-row">
                <span>support-hours</span>
                <span className="grade pass">passed</span>
              </div>
              <div className="hero-diff">
                <div>
                  <small>baseline expected</small>
                  <p>Refunds are available within 30 days.</p>
                </div>
                <div>
                  <small>candidate actual</small>
                  <p>Refunds are available within 14 days.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-steps" aria-label="How Spectra works">
          {steps.map((step) => (
            <article key={step.number} className="landing-step">
              <span className="step-number">{step.number}</span>
              <h2>{step.title}</h2>
              <p>{step.body}</p>
            </article>
          ))}
        </section>

        <section className="landing-split">
          <div>
            <span className="eyebrow">Hosted workspace</span>
            <h2>Managed execution, zero setup</h2>
            <p>
              Accounts, workspaces, roles, budgets, durable job queues and encrypted evidence live in Spectra. Sign in with your
              KasiTek identity, run the sample, then assess your own agents with verified HTTPS targets.
            </p>
            <Link className="btn btn-primary" to="/login">
              Start a managed workspace
            </Link>
          </div>
          <div>
            <span className="eyebrow">Direct connection</span>
            <h2>Or bring your own runner</h2>
            <p>
              Spectra is also an open-source headless evaluation server. Connect it directly from this browser — runs, suites,
              baselines and credentials never leave your infrastructure, and the hosted backend is never asked to reach your
              localhost.
            </p>
            <Link className="btn" to="/servers">
              View self-hosted connections
            </Link>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <Brand />
        <span>Open-source engine and CLI in Kasitek-Labs/evals · Account-free operation preserved.</span>
      </footer>
    </div>
  );
}
