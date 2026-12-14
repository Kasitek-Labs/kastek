import Image from "next/image";
import Link from "next/link";
import { products } from "./products";
import { SiteHeader } from "../site-header";
import { SiteFooter } from "../site-footer";
import styles from "./homepage.module.css";
import "./showcase.css";
export function LabsLanding() {
  return (
    <div id="top" className={styles.landing}>
      <a href="#products" className={styles.skip}>
        Skip to products
      </a>
      <SiteHeader />
      <main className="showcase">
        <section className="mountains">
          <div className="w">
            <h1>
              AI systems
              <br />
              for real-world work.
            </h1>
            <p>
              Developing dependable software products, intelligent agents and
              open-source infrastructure.
            </p>
            <div className="actions">
              <a className="btn" href="#products">
                Explore products ↓
              </a>
              <a className="btn outline" href="/get-quote">
                Work with us
              </a>
            </div>
          </div>
        </section>
        <section className="w space" id="products">
          <h2>Products</h2>
          <div className="grid">
            {products.map((p) => (
              <article key={p.slug}>
                <Link href={"/products/" + p.slug}>
                  <Image
                    src={"/labs-landing/" + p.slug + ".svg"}
                    unoptimized
                    width={420}
                    height={300}
                    alt=""
                  />
                  <h3>{p.name}</h3>
                </Link>
                <p>{p.summary}</p>
                <div className="card-actions">
                  <a
                    className="btn"
                    href={p.signup}
                    aria-label={"Get started with " + p.name}
                  >
                    Get started ↗
                  </a>
                  <Link
                    className="learn"
                    href={"/products/" + p.slug}
                    aria-label={"Learn more about " + p.name}
                  >
                    Learn more →
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className="w space service" id="services">
          <div>
            <h2>Services</h2>
            <a href="/get-quote">Request a quote ↗</a>
          </div>
          <div>
            <div className="item">
              <h3>AI integrations</h3>
              <p>
                Intelligent agents, workflow automation and AI-powered systems
                integrated into your existing business operations, with security
                and reliability at their core.
              </p>
            </div>
            <div className="item">
              <h3>Software development</h3>
              <p>
                End-to-end engineering of custom software, scalable platforms
                and the infrastructure behind them.
              </p>
            </div>
            <div className="item">
              <h3>Digital marketing</h3>
              <p>
                Brand strategy, content and data-driven campaigns focused on
                customer acquisition, retention and measurable business growth.
              </p>
            </div>
          </div>
        </section>
        <section className="stone">
          <div className="w row">
            <div>
              <h2>We build in the open.</h2>
              <p>
                Explore the code behind our work on agent execution, memory and
                evaluation.
              </p>
            </div>
            <a href="https://github.com/Kasitek-Labs">Explore GitHub ↗</a>
          </div>
        </section>
        <section className="w space row close">
          <h2>Have a project in mind?</h2>
          <a className="btn" href="/contact">
            Get in touch ↗
          </a>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
