import { useState } from "react";
import { Popover } from "@kasitek-labs/ui/popover";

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
  const products = productLinks();

  return (
    <div className="cloud-product-switcher">
      <Popover
        open={open}
        onOpenChange={setOpen}
        placement="bottom-start"
        role="dialog"
        label="KasiTek products"
        className="cloud-product-panel"
        unstyled
        trigger={
          <button
            type="button"
            className="icon-btn cloud-product-trigger"
            aria-label="KasiTek products"
            title="KasiTek products"
            aria-haspopup="true"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="16" height="16">
              {Array.from({ length: 9 }, (_, index) => (
                <circle key={index} cx={4 + (index % 3) * 8} cy={4 + Math.floor(index / 3) * 8} r="2" />
              ))}
            </svg>
          </button>
        }
      >
        {({ close }) => (
          <>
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
                    onClick={() => close()}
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
          </>
        )}
      </Popover>
    </div>
  );
}
