import { notFound } from "next/navigation";
import Link from "next/link";
import { products } from "@/components/landing/products";
import { Preview, Tour } from "@/components/landing/product-tour";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import styles from "@/components/landing/homepage.module.css";
import "@/components/landing/showcase.css";

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  return products.map(({ slug }) => ({ slug }));
}
export const dynamicParams = false;
async function getProduct({ params }: Props) {
  const { slug } = await params;
  return products.find((p) => p.slug === slug) ?? notFound();
}
export async function generateMetadata(props: Props) {
  const p = await getProduct(props);
  return { title: p.name + " | KasiTek Labs", description: p.description };
}
export default async function ProductPage(props: Props) {
  const p = await getProduct(props);
  const agency = p.slug === "agencies";
  const open = (
    <a className="btn" href={p.url}>
      {agency ? "Open portal" : "Open " + p.name} ↗
    </a>
  );
  return (
    <div className={styles.landing} id="top">
      <SiteHeader />
      <main
        className="showcase"
        style={{ "--tint": p.tint } as React.CSSProperties}
      >
        <section className="intro">
          <div className="w">
            <div className="crumb">
              <Link href="/#products">Products</Link>　/　{p.name}
            </div>
            <h1>{p.title}</h1>
            <p>{p.description}</p>
            <div className="actions">
              {open}
              <a className="btn outline" href="#tour">
                Take a tour ↓
              </a>
            </div>
            <Preview step={p.steps[0]} />
          </div>
        </section>
        <div className="caption">{p.caption} · Click to enlarge</div>
        <section className="space w" id="tour">
          <h2>Inside {p.name}</h2>
          <Tour steps={p.steps} caption={p.caption} />
        </section>
        <section className="space w service questions">
          <h2>Common questions</h2>
          <div>
            {p.faq.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
            <details>
              <summary>How much does it cost?</summary>
              <p>
                {agency
                  ? "Contact the team to discuss access and pricing for your agency."
                  : "See current pricing, included features and limits on the " +
                    p.name +
                    " site."}
              </p>
              <a href={agency ? "/contact" : p.url + "/pricing"}>
                {agency ? "Get in touch" : "View " + p.name + " pricing"} ↗
              </a>
            </details>
          </div>
        </section>
        <section className="end">
          <div className="w space row close">
            <h2>Explore {p.name}</h2>
            <div className="actions">
              {open}
              <Link className="btn outline" href="/contact">
                Contact us
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
