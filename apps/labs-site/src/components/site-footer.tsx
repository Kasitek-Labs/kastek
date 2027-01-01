import Link from "next/link";
import { SiteBrand } from "./site-header";
import styles from "./landing/homepage.module.css";

export function SiteFooter() {
  return (
    <footer id="contact" className={styles.siteFooter}>
      <div className={styles.wrap}>
        <div className={`${styles.foot} ${styles.footMain}`}>
          <SiteBrand />
          <div className={styles.footCols}>
            <nav className={styles.footCol} aria-label="Products">
              <h3>Products</h3>
              <Link href="/products/ripple">Ripple</Link>
              <Link href="/products/nexus">Nexus</Link>
              <Link href="/products/vessel">Vessel</Link>
              <Link href="/products/spectra">Spectra</Link>
            </nav>
            <nav className={styles.footCol} aria-label="Company">
              <h3>Company</h3>
              <Link href="/about">About</Link>
              <Link href="/get-quote">Get a quote</Link>
              <Link href="/contact">Contact</Link>
              <Link href="/meta-business-platform">Meta Platform</Link>
            </nav>
            <nav className={styles.footCol} aria-label="Legal">
              <h3>Legal</h3>
              <Link href="/privacy-policy">Privacy</Link>
              <Link href="/terms">Terms</Link>
              <Link href="/data-deletion">Data deletion</Link>
            </nav>
          </div>
        </div>
        <div className={styles.foot}>
          <small>© {new Date().getFullYear()} KasiTek Labs</small>
          <a href="#top">Back to top ↑</a>
        </div>
      </div>
    </footer>
  );
}
