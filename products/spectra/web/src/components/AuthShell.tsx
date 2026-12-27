import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import "../landing-fonts.css";
import "../spectra-auth.css";

/*
 * Approved public auth surface (typography/visual contract): keep
 * landing-fonts.css, spectra-auth.css, the cream/hash palette and the
 * raster/SVG brand asset unchanged. No console chrome or shared console
 * controls mount here.
 */

const DOCS_URL = "https://docs.kasitek.co.za/spectra/";
const GITHUB_URL = "https://github.com/Kasitek-Labs/evals";

export function SpectraAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="spectra-auth">
      <header className="spectra-auth-wrap">
        <Link className="spectra-auth-brand" to="/" aria-label="Spectra home">
          <img src="/spectra/svg/spectra-horizontal-on-light.svg" alt="Spectra" />
          <small>by KasiTek</small>
        </Link>
        <Link className="spectra-auth-back" to="/">
          Back to home
        </Link>
      </header>
      <main className="spectra-auth-main">
        <section className="spectra-auth-card">{children}</section>
      </main>
      <div className="spectra-auth-base">
        <footer className="spectra-auth-wrap">
          <span>© KasiTek Labs</span>
          <nav aria-label="Footer">
            <a href={DOCS_URL}>Docs</a>
            <a href={`${GITHUB_URL}/blob/main/LICENSE`}>Apache 2.0</a>
            <a href="https://kasitek.co.za/terms">Terms</a>
            <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
            <a href="mailto:contact@kasitek.co.za">Contact</a>
          </nav>
        </footer>
      </div>
    </div>
  );
}
