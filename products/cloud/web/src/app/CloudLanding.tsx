import { NexusPreview } from "./NexusPreview";
import { useEffect, useRef } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import "../styles/cloud-landing-fonts.css";
import "../styles/cloud-landing.css";

/*
 * Approved public landing surface: light-only canvas artwork, cream/ink
 * palette, Geist Cloud typography and the horizontal Nexus brand asset stay
 * scoped in cloud-landing.css. No console shell, reset or appearance tokens
 * mount here; shared controls are styled through the scoped public rules.
 */

export function CloudLanding({ pricing = false }: { pricing?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = pricing ? "Pricing — Nexus" : "Nexus by KasiTek — Build and operate AI agents";
    return () => {
      document.title = previousTitle;
    };
  }, [pricing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paint = () => {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      const ratio = Math.min(devicePixelRatio, 2, 2600 / canvas.clientWidth);
      const w = (canvas.width = Math.floor(canvas.clientWidth * ratio));
      const h = (canvas.height = Math.floor(canvas.clientHeight * ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      let seed = 6491;
      const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
      const noise = Array.from({ length: 8192 }, () => rand() - .5);
      function sample(x: number) {
        let i = Math.floor(x);
        let t = x - i;
        t = t * t * (3 - 2 * t);
        return noise[i % 8192] * (1 - t) + noise[(i + 1) % 8192] * t;
      }
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#f8f7f2");
      sky.addColorStop(.24, "#f5f2e9");
      sky.addColorStop(.62, "#f4dfbe");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      const sun = Math.min(w * .056, h * .155);
      ctx.fillStyle = "#eb7950";
      ctx.beginPath();
      ctx.arc(w * .63, h * (w / h < 1.7 ? .355 : .39), sun, 0, Math.PI * 2);
      ctx.fill();
      const hills: Array<[string, number[]]> = [
        ["#d7d5bd", [.29, .35, .24, .36, .38, .44, .37, .45, .32, .27, .30]],
        ["#b3c6b4", [.16, .29, .37, .35, .45, .43, .49, .42, .40, .27, .13]],
        ["#8cafa3", [.34, .38, .44, .51, .48, .57, .54, .49, .36, .36, .25]],
        ["#658f86", [.23, .40, .50, .54, .62, .65, .58, .56, .49, .39, .37]],
        ["#437b73", [.47, .44, .51, .58, .67, .69, .75, .60, .55, .51, .39]],
        ["#28635b", [.38, .53, .60, .69, .73, .80, .73, .70, .63, .53, .50]],
        ["#174c45", [.68, .61, .68, .74, .84, .88, .84, .75, .72, .61, .56]],
        ["#0c3833", [.65, .74, .80, .84, .89, .95, .90, .84, .79, .76, .66]],
      ];
      hills.forEach(([color, points], j) => {
        const fill = ctx.createLinearGradient(0, h * .28, 0, h);
        fill.addColorStop(0, color);
        fill.addColorStop(1, j < 6 ? color + "99" : color);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x++) {
          const u = x / w * 10;
          const i = Math.min(9, Math.floor(u));
          const t = u - i;
          let y = points[i] * (1 - t) + points[i + 1] * t;
          for (let f = 1; f <= 256; f *= 2) y += sample(x / h * f * 3 + j * 501 + 11) * .066 / Math.pow(f, .67);
          ctx.lineTo(x, y * h);
        }
        ctx.lineTo(w, h);
        ctx.fill();
      });
      const pixels = ctx.getImageData(0, 0, w, h);
      const d = pixels.data;
      for (let i = 0; i < d.length; i += 4) {
        const depth = i / d.length;
        const grain = (rand() + rand() - 1) * Math.min(30, depth * 46);
        for (let k = 0; k < 3; k++) d[i + k] += grain;
      }
      ctx.putImageData(pixels, 0, 0);
    };

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [pricing]);

  return (
    <div className="cloud-landing">
      <main>
        <section className={pricing ? "pricing-page" : "hero"}>
          <nav aria-label="Main">
            <a className="brand" href="/" aria-label="Nexus home">
              <img src="/nexus/svg/nexus-horizontal-on-light.svg" alt="Nexus" />
              <small>by KasiTek</small>
            </a>
            <div className="links">
              <a href="/#product">Overview</a>
              <a href="/pricing" aria-current={pricing ? "page" : undefined}>Pricing</a>
              <a href={docsHelpUrl("nexus", "overview")}>Docs</a>
              <a href="https://github.com/Kasitek-Labs/agents">GitHub</a>
              <Button asChild variant="ghost" className="action">
                <Link to="/login">Sign in</Link>
              </Button>
            </div>
          </nav>
          {pricing ? <Pricing /> : <>
          <div className="intro">
            <h1>Build and operate AI agents.</h1>
            <p>Create, deploy and manage AI agents.</p>
            <div className="buttons">
              <Button asChild variant="ghost" className="action">
                <Link to="/get-started">
                  Get started
                  <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6">
                    <path d="M2 10h15m-6-6 6 6-6 6" />
                  </svg>
                </Link>
              </Button>
              <a className="secondary" href="#product">See the console <span aria-hidden="true">↓</span></a>
            </div>
          </div>
          <div className="land" />
          <canvas ref={canvasRef} aria-hidden="true" />
          </>}
        </section>
        {!pricing && <section id="product">
          <div className="summary">
            <h2>Your agent workspace</h2>
          </div>
          <NexusPreview />
        </section>}
      </main>
      <footer>
        <a className="brand" href="/" aria-label="Nexus home">
          <img src="/nexus/svg/nexus-horizontal-on-light.svg" alt="Nexus" />
          <small>by KasiTek</small>
        </a>
        <div className="links">
          <a href={docsHelpUrl("nexus", "overview")}>Docs</a>
          <a href="https://github.com/Kasitek-Labs/agents">GitHub</a>
          <a href="/pricing">Pricing</a>
          <a href="https://kasitek.co.za/terms">Terms</a>
          <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </div>
      </footer>
    </div>
  );
}

const planRows = [
  ["Local connections", "Unlimited", "Unlimited", "Unlimited"],
  ["Remote connections", "1", "Unlimited*", "Unlimited*"],
  ["Agent creation", "Unlimited", "Unlimited", "Unlimited"],
  ["Team members", "1", "5", "Custom"],
  ["Basic observability", "Included", "Included", "Included"],
  ["Advanced governance", "—", "Included", "Included"],
  ["Spectra integration", "Basic", "Advanced", "Custom"],
  ["Managed hosting", "Paid separately", "Paid separately", "Custom"],
];

function Pricing() {
  return (
    <div className="nexus-plans">
      <h1>Nexus pricing</h1>
      <p>Run Nexus on your own infrastructure for free.</p>
      <Button asChild variant="ghost" className="action">
        <a href="https://github.com/Kasitek-Labs/agents">Start self-hosting ↗</a>
      </Button>
      <h2>Console plans <span>Coming soon</span></h2>
      <p>Proposed features and limits.</p>
      <div className="plan-grid" role="region" aria-label="Compare upcoming Nexus plans" tabIndex={0}>
        <Table aria-label="Proposed console plans">
          <TableHeader>
            <TableRow>{["Feature", "Free", "Pro", "Enterprise"].map(name => <TableHead scope="col" key={name}>{name}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {planRows.map(([feature, ...values]) => (
              <TableRow key={feature}>
                <TableHead scope="row">{feature}</TableHead>
                {values.map((value, index) => <TableCell key={index}>{value}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <small>* Subject to reasonable usage limits. Remote connections use your own servers.</small>
    </div>
  );
}
