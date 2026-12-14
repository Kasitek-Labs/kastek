"use client";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import styles from "./homepage.module.css";

const products = [
  {
    id: "growth",
    name: "Growth",
    summary:
      "Manage customer conversations, run campaigns and track which ones bring in new leads.",
    description:
      "Follow a customer from their first message to their next purchase. Group contacts by interest, send a targeted campaign and see who responds.",
    secondaryHref: "/pricing",
    secondaryLabel: "View plans",
  },
  {
    id: "agents",
    name: "Agents",
    summary:
      "Build and deploy AI agents that use your tools, share context and work together.",
    description:
      "Build, deploy and operate AI agents with tool calling, memory, context management, API integrations and multi-agent orchestration.",
    secondaryHref: "/playground",
    secondaryLabel: "Try Playground",
  },
  {
    id: "agencies",
    name: "Agencies",
    summary:
      "Give each client a dedicated workspace and deliver services under your own brand.",
    description:
      "Run several client accounts from one place. Switch between workspaces to manage campaigns and share reports with each client under your agency’s brand.",
    secondaryHref: "/pricing",
    secondaryLabel: "View plans",
  },
];
export function LabsLanding() {
  const [product, setProduct] = useState(products[0]);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className={styles.landing} id="home">
      <a href="#products" className={styles.skip}>
        Skip to products
      </a>
      <SiteHeader />
      <main>
        <section className={styles.hero} id="company">
          <div className={styles.wrap}>
            <div className={styles.copy}>
              <h1>
                Dependable AI
                <br />
                products and services.
              </h1>
              <p>
                We build AI agents, business software and the open-source tools
                that power them.
              </p>
              <div className={styles.actions}>
                <a className={styles.btn} href="#products">
                  Explore products <span aria-hidden="true">↓</span>
                </a>
                <Link
                  className={`${styles.btn} ${styles.outline}`}
                  href="/get-quote"
                >
                  Work with us
                </Link>
              </div>
            </div>
          </div>
        </section>
        <section
          id="products"
          className={`${styles.wrap} ${styles.area} ${styles.products}`}
        >
          <h2>Products</h2>
          <div className={styles.gallery}>
            {products.map((item) => (
              <article key={item.id}>
                <button
                  className={styles.card}
                  aria-haspopup="dialog"
                  onClick={() => {
                    setProduct(item);
                    dialog.current?.showModal();
                  }}
                >
                  <Image
                    src={`/labs-landing/${item.id}.svg`}
                    unoptimized
                    width={420}
                    height={300}
                    alt=""
                  />
                  <span>
                    {item.name}
                    <i aria-hidden="true">↗</i>
                  </span>
                </button>
                <p>{item.summary}</p>
              </article>
            ))}
          </div>
        </section>
        <section
          id="services"
          className={`${styles.wrap} ${styles.area} ${styles.split}`}
        >
          <div>
            <h2>Services</h2>
            <p>Work with our team on your next project.</p>
            <Link
              className={`${styles.textlink} ${styles.serviceLink}`}
              href="/get-quote"
            >
              Request a quote <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <div>
            <details>
              <summary>AI integrations</summary>
              <p>
                Connect AI agents to your existing software so they can answer
                customer questions, check availability and schedule
                appointments.
              </p>
            </details>
            <details>
              <summary>Software development</summary>
              <p>
                We design, build and maintain web applications, APIs and
                internal tools around the way your team works.
              </p>
            </details>
            <details>
              <summary>Digital marketing</summary>
              <p>
                We plan campaigns, create content and measure which channels
                turn visitors into customers.
              </p>
            </details>
          </div>
        </section>
        <section className={styles.opensource} id="open-source">
          <div className={`${styles.wrap} ${styles.openGrid}`}>
            <div>
              <h2>We build in the open.</h2>
            </div>
            <div>
              <p>
                We develop and maintain open-source infrastructure for building,
                executing and evaluating AI agents.
              </p>
              <a
                className={styles.textlink}
                href="https://github.com/Kasitek-Labs"
                target="_blank"
                rel="noopener noreferrer"
              >
                Explore our open source <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="detail-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <form method="dialog">
            <button className={styles.close} aria-label="Close">
              ×
            </button>
          </form>
          <h2 id="detail-title">{product.name}</h2>
          <p>{product.description}</p>
          <div className={styles.dialogActions}>
            <Link href="/waitlist" className={styles.btn}>
              Join waitlist <span aria-hidden="true">↗</span>
            </Link>
            <Link
              href={product.secondaryHref}
              className={`${styles.btn} ${styles.outline}`}
            >
              {product.secondaryLabel}
            </Link>
          </div>
        </div>
      </dialog>
    </div>
  );
}
