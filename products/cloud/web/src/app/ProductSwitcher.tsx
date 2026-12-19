import { useEffect, useId, useRef, useState } from "react";

interface ProductLink {
  id: string;
  name: string;
  tagline: string;
  url: string;
  mark: string;
  current?: boolean;
}

function envUrl(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password) {
      return parsed.toString().replace(/\/+$/, "");
    }
  } catch {
    // Fall through to the documented default.
  }
  return fallback;
}

export function productLinks(): ProductLink[] {
  const env = import.meta.env as unknown as Record<string, string | undefined>;
  return [
    {
      id: "nexus",
      name: "Nexus",
      tagline: "Agents & deployments",
      url: envUrl(env.VITE_PRODUCT_NEXUS_URL, "https://nexus.kasitek.co.za"),
      mark: "/nexus/products/nexus.svg",
      current: true,
    },
    {
      id: "ripple",
      name: "Ripple",
      tagline: "Marketing & campaigns",
      url: envUrl(env.VITE_PRODUCT_RIPPLE_URL, "https://ripple.kasitek.co.za"),
      mark: "/nexus/products/ripple.svg",
    },
    {
      id: "vessel",
      name: "Vessel",
      tagline: "Client workspaces",
      url: envUrl(env.VITE_PRODUCT_VESSEL_URL, "https://vessel.kasitek.co.za"),
      mark: "/nexus/products/vessel.svg",
    },
    {
      id: "spectra",
      name: "Spectra",
      tagline: "Evaluations & testing",
      url: envUrl(env.VITE_PRODUCT_SPECTRA_URL, "https://spectra.kasitek.co.za"),
      mark: "/nexus/products/spectra.svg",
    },
    {
      id: "console",
      name: "KasiTek Console",
      tagline: "Organisation & access",
      url: envUrl(env.VITE_PRODUCT_CONSOLE_URL, "https://console.kasitek.co.za"),
      mark: "/nexus/products/kasitek.png",
    },
  ];
}

export function ProductSwitcher() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const products = productLinks();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="cloud-product-switcher" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="icon-btn cloud-product-trigger"
        aria-label="KasiTek products"
        title="KasiTek products"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="16" height="16">
          {Array.from({ length: 9 }, (_, index) => (
            <circle key={index} cx={4 + (index % 3) * 8} cy={4 + Math.floor(index / 3) * 8} r="2" />
          ))}
        </svg>
      </button>
      {open ? (
        <div id={panelId} className="cloud-product-panel" role="dialog" aria-label="KasiTek products">
          <div className="cloud-product-panel-title">KasiTek products</div>
          <div className="cloud-product-grid">
            {products.map((product) =>
              product.current ? (
                <div key={product.id} className="cloud-product-item is-current" aria-current="page">
                  <img src={product.mark} alt="" aria-hidden="true" />
                  <span>
                    <strong>{product.name}</strong>
                    <small>{product.tagline} · Current</small>
                  </span>
                </div>
              ) : (
                <a
                  key={product.id}
                  className="cloud-product-item"
                  href={product.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={() => setOpen(false)}
                >
                  <img src={product.mark} alt="" aria-hidden="true" />
                  <span>
                    <strong>{product.name}</strong>
                    <small>{product.tagline}</small>
                  </span>
                </a>
              ),
            )}
          </div>
          <p className="cloud-product-note">Each product checks its own permissions.</p>
        </div>
      ) : null}
    </div>
  );
}
