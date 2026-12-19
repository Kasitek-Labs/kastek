import { useEffect, useRef } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Link } from "react-router-dom";
import "../landing-fonts.css";
import "../landing.css";

export default function LandingPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const d = Math.min(3, Math.max(2, devicePixelRatio), 4500 / w);
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
      ctx.scale(d, d);
      const { sin, cos, PI, exp } = Math;
      const bell = (x: number, a: number, b: number) => exp(-(((x - a) / b) ** 2));
      const y = (x: number, z: number) => {
        const crest = .57 * bell(x, .76 - .18 * z, .134 + .04 * z) + .29 * bell(x, .15 + .24 * z, .16) + .23 * bell(x, 1.07, .17);
        return .60 + .44 * z + (.065 * sin(11 * x - 5 * z) + .026 * sin(20 * x + 6 * z) - crest * (.74 + .22 * cos(z * 5.6))) * (1 - z);
      };
      const ink = "#191b12";
      const pitch = w < 600 ? 4.1 : 5.2;
      ctx.fillStyle = ink;
      for (let j = 0; j < 78; j++) {
        const z = j / 77;
        const offset = 0;
        ctx.beginPath();
        for (let i = -1; i <= w / pitch + 1; i++) {
          const x = (i + .32 * sin(z * PI * 1.5)) * pitch / w;
          const v = y(x, z);
          const r = pitch * (.13 + .64 * z + .22 * (.5 + .5 * cos(x * 17 - 5 * z)) * (.35 + .65 * z));
          const px = x * w + pitch * .38 * sin(x * 7 + z * 8);
          const py = (v + offset * z) * h;
          ctx.moveTo(px + r, py);
          ctx.arc(px, py, r, 0, PI * 2);
        }
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= w; i++) ctx.lineTo(i, h * (.96 + .02 * sin(i / w * 10 + .4)));
      ctx.lineTo(w, h);
      ctx.fill();
      const x = .756 * w;
      const yy = y(.756, 0) * h;
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.moveTo(x, yy - 8);
      ctx.lineTo(x, Math.max(10, yy - 37));
      ctx.stroke();
      ctx.fillStyle = "#ed4a1b";
      ctx.beginPath();
      ctx.arc(x, yy, w < 600 ? 5 : 7, 0, Math.PI * 2);
      ctx.fill();
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="evals-landing">
      <div className="sheet">
        <header className="wrap">
          <div className="brand">
            <img src="/spectra/svg/spectra-horizontal-on-light.svg" alt="Spectra" />
            <small>by KasiTek</small>
          </div>
          <nav aria-label="Main">
            <a href={docsHelpUrl("spectra", "overview")}>Docs</a>
            <a href="https://github.com/Kasitek-Labs/evals">GitHub ↗</a>
            <Link to="/login">Sign in</Link>
          </nav>
        </header>
        <main className="wrap">
          <h1>Build more reliable agents.</h1>
          <div className="below">
            <p>Tools for running reproducible evaluations across agents, models and environments.</p>
            <Link className="start" to="/get-started">
              Get started
              <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none">
                <path d="M2 10h16m-7-7 7 7-7 7" />
              </svg>
            </Link>
          </div>
        </main>
        <div className="land" aria-hidden="true">
          <canvas ref={canvasRef} />
        </div>
        <div className="base">
          <footer className="wrap">
            <span>© KasiTek Labs</span>
            <nav aria-label="Footer">
              <a href={docsHelpUrl("spectra", "overview")}>Docs</a>
              <a href="https://github.com/Kasitek-Labs/evals">GitHub</a>
              <a href="https://github.com/Kasitek-Labs/evals/blob/main/LICENSE">Apache 2.0</a>
              <a href="https://kasitek.co.za/terms">Terms</a>
              <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
              <a href="mailto:contact@kasitek.co.za">Contact</a>
            </nav>
          </footer>
        </div>
      </div>
    </div>
  );
}
