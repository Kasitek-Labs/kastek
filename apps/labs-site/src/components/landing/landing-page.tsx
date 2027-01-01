import Image from "next/image";
import Link from "next/link";
import { products } from "./products";
import { LandingV2Header } from "./landing-v2-header";
import { ArrowIcon } from "./landing-v2-arrow";
import styles from "./landing-v2.module.css";

const productOrder = ["nexus", "ripple", "vessel", "spectra"];
const orderedProducts = productOrder
  .map((slug) => products.find((product) => product.slug === slug))
  .filter((product): product is (typeof products)[number] => Boolean(product));

const repos = [
  { name: "Agents", description: "Agent server", href: "https://github.com/Kasitek-Labs/agents" },
  { name: "Runtime", description: "Agent orchestration", href: "https://github.com/Kasitek-Labs/runtime" },
  { name: "Execution", description: "Durable workflows", href: "https://github.com/Kasitek-Labs/execution" },
  { name: "Evals", description: "Agent testing", href: "https://github.com/Kasitek-Labs/evals" },
];

export function LabsLanding() {
  return (
    <div id="top" className={styles.page}>
      <LandingV2Header />
      <main>
        <section className={`${styles.hero} ${styles.wrap}`}>
          <h1>
            AI systems
            <br />
            for real-world work.
          </h1>
          <div className={styles.flex}>
            <p>We build software products, AI agents and open-source infrastructure.</p>
            <div className={styles.actions}>
              <a className={styles.btn} href="#products">
                Explore products ↓
              </a>
              <Link className={styles.link} href="/get-quote">
                Work with us <ArrowIcon />
              </Link>
            </div>
          </div>
        </section>

        <section className={`${styles.products} ${styles.wrap}`} id="products">
          <h2>Products</h2>
          {orderedProducts.map((product) => (
            <article className={styles.product} key={product.slug}>
              <h3>
                <Link href={`/products/${product.slug}`}>
                  <Image src={product.image} alt="" width={42} height={42} unoptimized />
                  {product.name}
                </Link>
              </h3>
              <p>{product.summary}</p>
              <a className={styles.link} href={product.url} aria-label={`Open ${product.name}`}>
                Open <ArrowIcon />
              </a>
            </article>
          ))}
        </section>

        <section className={styles.services} id="services">
          <div className={styles.wrap}>
            <div className={styles.flex}>
              <h2>Services</h2>
              <Link className={styles.link} href="/get-quote">
                Discuss a project <ArrowIcon />
              </Link>
            </div>
            <div className={styles.cols}>
              <article>
                <h3>AI integrations</h3>
                <p>Connect an AI assistant to your company’s knowledge, inbox and booking tools.</p>
              </article>
              <article>
                <h3>Software development</h3>
                <p>
                  We build custom software, from internal tools for your team to platforms your customers use every
                  day.
                </p>
              </article>
              <article>
                <h3>Digital marketing</h3>
                <p>We plan campaigns, create content and track which channels bring in customers.</p>
              </article>
            </div>
          </div>
        </section>

        <section className={styles.opensource}>
          <div className={styles.wrap}>
            <div>
              <h2>Open source</h2>
              <p>Explore the code we use to run and evaluate AI agents.</p>
              <a className={styles.link} href="https://github.com/Kasitek-Labs">
                Visit GitHub <ArrowIcon />
              </a>
            </div>
            <div>
              {repos.map((repo) => (
                <a className={styles.repo} href={repo.href} key={repo.name}>
                  <b>{repo.name}</b>
                  <span>{repo.description}</span>
                  <ArrowIcon />
                </a>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className={`${styles.wrap} ${styles.footer}`}>
        <Link className={styles.brand} href="/" aria-label="KasiTek Labs home">
          <Image src="/logo.png" alt="" width={32} height={32} />
          KasiTek Labs
        </Link>
        <nav className={styles.nav} aria-label="Footer">
          <a href="#products">Products</a>
          <a href="#services">Services</a>
          <Link href="/about">About</Link>
          <a href="https://docs.kasitek.co.za">Docs</a>
          <Link href="/contact">Contact</Link>
        </nav>
        <div className={`${styles.flex} ${styles.legal}`}>
          <small>© 2027 KasiTek Labs</small>
          <nav className={styles.nav} aria-label="Legal">
            <Link href="/privacy-policy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/data-deletion">Data deletion</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
