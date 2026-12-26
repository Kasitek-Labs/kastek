import { Link, useNavigate } from "react-router";
import { useEffect } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import styles from "./growth-landing.module.css";
import { getCoreSession } from "../lib/core-auth";

export const meta = () => [
  { name: "robots", content: "index, follow" },
  { title: "Ripple by KasiTek — Marketing and customer management" },
  { name: "description", content: "Manage your marketing, customer conversations and bookings in one place, with AI teammates to help along the way." },
  { tagName: "link", rel: "canonical", href: "https://app.kasitek.co.za/" },
  { property: "og:title", content: "Ripple by KasiTek — Marketing and customer management" },
  { property: "og:description", content: "Manage your marketing, customer conversations and bookings in one place, with AI teammates to help along the way." },
  { property: "og:url", content: "https://app.kasitek.co.za/" },
  { property: "og:type", content: "website" },
  { name: "twitter:card", content: "summary" },
];

export default function GrowthLandingPage() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    void getCoreSession().then((session) => { if (active && session?.user) navigate("/growth/campaigns", { replace: true }); }).catch(() => {});
    return () => { active = false; };
  }, [navigate]);

  return (
    <div className={styles.page}>
      <main>
        <section className={styles.hero}>
          <header className={`${styles.wrap} ${styles.header}`}>
            <div className={styles.brand}>
              <img src="/ripple/svg/ripple-horizontal-on-light.svg" alt="Ripple" />
              <small>by KasiTek</small>
            </div>
            <nav className={styles.nav}>
              <Link to="/pricing">Pricing</Link>
              <Link className={styles.login} to="/login">Sign in</Link>
            </nav>
          </header>
          <div className={`${styles.intro} ${styles.wrap}`}>
            <div className={styles.copy}>
              <h1>Grow your<br />business.</h1>
              <p>Manage your marketing, customer conversations and bookings in one place, with AI teammates to help along the way.</p>
              <div className={styles.links}>
                <Link className={styles.button} to="/signup">
                  Get started
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M2 10h15m-6-6 6 6-6 6" />
                  </svg>
                </Link>
              </div>
            </div>
            <svg className={styles.art} viewBox="0 0 660 620" xmlns="http://www.w3.org/2000/svg" aria-label="An illustrated citrus tree with flowers and ripe oranges" role="img">
              <defs>
                <filter id="g-paper" x="0" y="0" width="100%" height="100%">
                  <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" stitchTiles="stitch" result="grain" />
                  <feColorMatrix in="grain" type="saturate" values="0" />
                  <feComponentTransfer>
                    <feFuncA type="linear" slope=".48" />
                  </feComponentTransfer>
                  <feComposite in2="SourceGraphic" operator="in" result="dust" />
                  <feBlend in="SourceGraphic" in2="dust" mode="overlay" />
                </filter>
                <linearGradient id="g-orange" x1=".12" y1="0" x2=".88" y2="1">
                  <stop stopColor="#ffae14" />
                  <stop offset=".6" stopColor="#ff6814" />
                  <stop offset="1" stopColor="#ef3917" />
                </linearGradient>
                <linearGradient id="g-leaf">
                  <stop stopColor="#153e30" />
                  <stop offset="1" stopColor="#458037" />
                </linearGradient>
                <g id="g-blade">
                  <path d="M0 0C36-64 133-79 207-35Q149 54 0 0Z" fill="url(#g-leaf)" />
                  <path d="M0 0Q89-33 207-35Q149 54 0 0" fill="#17462c" opacity=".52" />
                </g>
                <g id="g-fruit">
                  <path d="M-3-101C57-110 111-69 112-6S72 107 0 108-114 63-109-5-63-107-3-101Z" fill="url(#g-orange)" />
                  <path d="M-35-99Q-13-101-4-115L3-107 24-108 9-98 19-87-3-94-20-86-16-97Z" fill="#245336" />
                </g>
                <g id="g-petal">
                  <path d="M0 0C-45-43-25-75-3-68C21-79 35-46 0 0" fill="currentColor" />
                </g>
                <g id="g-bloom">
                  <use href="#g-petal" />
                  <use href="#g-petal" transform="rotate(60)" />
                  <use href="#g-petal" transform="rotate(120)" />
                  <use href="#g-petal" transform="rotate(180)" />
                  <use href="#g-petal" transform="rotate(240)" />
                  <use href="#g-petal" transform="rotate(300)" />
                  <circle r="16" fill="#ffab0c" />
                  <circle r="7" fill="#76201a" />
                </g>
              </defs>
              <g filter="url(#g-paper)">
                <path d="M295 602Q361 390 285 162Q393 359 319 602ZM332 485Q309 353 94 257Q289 320 337 447ZM330 407Q359 215 521 113Q381 222 330 432ZM322 300Q274 193 151 145Q271 171 322 283ZM335 498Q429 368 563 352Q431 382 330 523Z" fill="#21452d" />
                <use href="#g-blade" transform="translate(294 188) rotate(-101) scale(.8)" />
                <use href="#g-blade" transform="translate(305 222) rotate(-48) scale(.98)" />
                <use href="#g-blade" transform="translate(280 211) rotate(-144) scale(.95)" />
                <use href="#g-blade" transform="translate(229 178) rotate(168) scale(.68)" />
                <use href="#g-blade" transform="translate(328 360) rotate(-132) scale(.92)" />
                <use href="#g-blade" transform="translate(430 204) rotate(-20) scale(.93)" />
                <use href="#g-blade" transform="translate(451 181) rotate(31) scale(.94)" />
                <use href="#g-blade" transform="translate(186 309) rotate(-157) scale(.82)" />
                <use href="#g-blade" transform="translate(326 507) rotate(-167) scale(1.22)" />
                <use href="#g-blade" transform="translate(323 550) rotate(177) scale(.87)" />
                <use href="#g-blade" transform="translate(364 464) rotate(-44) scale(.86)" />
                <use href="#g-blade" transform="translate(440 404) rotate(42) scale(.98)" />
                <use href="#g-blade" transform="translate(343 523) rotate(31) scale(.73)" />
                <use href="#g-fruit" transform="translate(458 284) rotate(7) scale(1.13)" />
                <use href="#g-fruit" transform="translate(200 385) rotate(-12) scale(.89)" />
                <use href="#g-blade" transform="translate(465 177) rotate(157) scale(.62)" />
                <use href="#g-blade" transform="translate(181 298) rotate(162) scale(.69)" />
                <use href="#g-bloom" transform="translate(163 158) rotate(14) scale(.94)" color="#fffbee" />
                <use href="#g-bloom" transform="translate(380 421) rotate(-10) scale(.8)" color="#ff99b1" />
                <use href="#g-bloom" transform="translate(520 114) rotate(10) scale(.57)" color="#fffbee" />
                <use href="#g-bloom" transform="translate(100 492) rotate(-21) scale(.53)" color="#fffbee" />
              </g>
            </svg>
          </div>
        </section>
      </main>
      <footer className={`${styles.wrap} ${styles.footer}`}>
        <span>© KasiTek Labs</span>
        <nav aria-label="Footer">
          <a href={docsHelpUrl("ripple", "overview")}>Docs</a>
          <Link to="/pricing">Pricing</Link>
          <a href="https://kasitek.co.za/terms">Terms</a>
          <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </nav>
      </footer>
    </div>
  );
}
