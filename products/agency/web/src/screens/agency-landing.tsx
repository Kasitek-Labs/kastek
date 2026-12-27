import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Link } from "react-router";
import "../styles/agency-landing-fonts.css";
import "../styles/agency-landing.css";

type Row = [string, string];

interface Client {
  name: string;
  paper: string;
  ink: string;
  category: string;
  rows: Row[];
}

const clients: Client[] = [
  {
    name: "Forma Studio",
    paper: "#3242cc",
    ink: "#fff6dc",
    category: "Interior design",
    rows: [
      ["Kitchen renovation enquiry", "New lead"],
      ["Consultation with Thandi", "Booked"],
      ["November lead report", "Available"],
    ],
  },
  {
    name: "Northline",
    paper: "#f7afc4",
    ink: "#3c1824",
    category: "Travel",
    rows: [
      ["Garden Route itinerary", "New enquiry"],
      ["Weekend hiking tour", "Confirmed"],
      ["November bookings", "Available"],
    ],
  },
  {
    name: "Arc & Co.",
    paper: "#e9eb76",
    ink: "#222511",
    category: "Architecture",
    rows: [
      ["Office fit-out brief", "New lead"],
      ["Site visit in Rosebank", "Scheduled"],
      ["November enquiries", "Available"],
    ],
  },
];

type ModalKind = "preview" | "about";

function artwork(index: number): ReactNode {
  if (index === 0) {
    return Array.from({ length: 28 }, (_, k) => (
      <ellipse key={k} rx="127" ry="48" transform={`rotate(${k * 6.42857})`} />
    ));
  }
  if (index === 1) {
    return Array.from({ length: 23 }, (_, k) => (
      <path
        key={k}
        d={`M-124 ${k * 6 - 60} Q-60 ${k * 6 - 185} 0 ${k * 6 - 60} T124 ${k * 6 - 60}`}
      />
    ));
  }
  return Array.from({ length: 20 }, (_, k) => (
    <rect
      key={k}
      x="-87"
      y="-87"
      width="174"
      height="174"
      transform={`rotate(${k * 4.5}) scale(${1 - k * .036})`}
    />
  ));
}

export default function AgencyLandingScreen() {
  const [current, setCurrent] = useState(0);
  const [modal, setModal] = useState<ModalKind | null>(null);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Vessel by KasiTek — Client workspaces";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const move = (delta: number) => {
    setCurrent((value) => (value + delta + 3) % 3);
  };

  const openPreview = (index = current) => {
    setCurrent(index);
    setModal("preview");
  };

  const client = clients[current];
  const modalContent =
    modal === "preview"
      ? {
          brand: "Fieldwork Agency",
          color: client.paper,
          ink: client.ink,
          title: client.name,
          description: "Your latest updates from Fieldwork.",
          rows: client.rows,
          action: (
            <div className="toolbar">
              <span>Sample client portal</span>
              <Button type="button" variant="ghost" onClick={() => move(1)}>
                Next client →
              </Button>
            </div>
          ),
        }
      : modal === "about"
        ? {
            brand: "Vessel by KasiTek",
            color: "#201f19",
            ink: "#fff",
            title: "How it works",
            description: "Your team manages every account. Clients only see their own workspace.",
            rows: [
              ["Set your agency name, colours and logo.", "01"],
              ["Create a workspace for each client.", "02"],
              ["Invite clients to follow leads and read reports.", "03"],
            ] as Row[],
            action: (
              <div className="toolbar">
                <Button type="button" variant="ghost" onClick={() => setModal("preview")}>
                  Explore a sample portal →
                </Button>
              </div>
            ),
          }
        : null;

  return (
    <div className="agencies-landing">
      <div className="paper">
        <header>
          <div className="word">
            <img src="/vessel/svg/vessel-horizontal-on-light.svg" alt="Vessel" />
            <small>by KasiTek</small>
          </div>
          <div className="right">
            <Button type="button" variant="ghost" onClick={() => setModal("about")}>
              How it works
            </Button>
            <Link to="/login?audience=partner">
              Sign in
              <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6">
                <path d="M4 16 16 4M5 4h11v11" />
              </svg>
            </Link>
          </div>
        </header>
        <main>
          <div className="copy">
            <h1>Give clients<br />a place of<br />their own.</h1>
            <p>Bring leads, conversations and reports together in a private client portal that carries your agency’s brand.</p>
            <Link className="cta" to="/register">
              Get started
              <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.5">
                <path d="M2 10h15m-6-6 6 6-6 6" />
              </svg>
            </Link>
          </div>
          <div className="showcase" aria-label="Explore example client portals">
            <div className="stage" id="stack">
              {clients.map((item, i) => {
                const pos = (i - current + 3) % 3;
                return (
                  <Button
                    key={item.name}
                    type="button"
                    variant="ghost"
                    className="folder"
                    data-pos={pos}
                    style={{ "--color": item.paper, color: item.ink } as CSSProperties}
                    aria-label={`Preview ${item.name}`}
                    onClick={() => (current === i ? openPreview(i) : move(i - current))}
                  >
                    <span className="tab">
                      <span>Client file</span>
                      0{i + 1}
                    </span>
                    <span className="front">
                      <span className="folder-title">{item.name}</span>
                      <span className="plate">↗</span>
                      <svg className="art" aria-hidden="true" viewBox="-136 -136 272 272" stroke="currentColor" fill="none" strokeWidth="1.45">
                        {artwork(i)}
                      </svg>
                      <span className="fine">
                        {item.category}
                        <span className="barcode" />
                      </span>
                    </span>
                  </Button>
                );
              })}
            </div>
            <div className="index">
              <Button
                type="button"
                variant="ghost"
                className="arrow"
                onClick={() => move(-1)}
                aria-label="Previous client"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M18 10H3m6-6-6 6 6 6" />
                </svg>
              </Button>
              <Button
                type="button"
                variant="ghost"
                id="open"
                onClick={() => openPreview()}
                aria-live="polite"
              >
                Open {client.name} ↗
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="arrow"
                onClick={() => move(1)}
                aria-label="Next client"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M2 10h15m-6-6 6 6-6 6" />
                </svg>
              </Button>
            </div>
          </div>
        </main>
        <footer>
          <span>© KasiTek Labs</span>
          <div className="footnav">
            <Button type="button" variant="ghost" onClick={() => setModal("about")}>
              How it works
            </Button>
            <a href={docsHelpUrl("vessel", "overview")}>Docs</a>
            <a href="https://kasitek.co.za/terms">Terms</a>
            <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
            <a href="mailto:contact@kasitek.co.za">Contact</a>
          </div>
        </footer>
      </div>
      <Dialog open={modal !== null} onOpenChange={(open) => { if (!open) setModal(null); }}>
        <DialogContent
          id="portal"
          className="agencies-landing agencies-landing-dialog"
          showCloseButton={false}
        >
          {modalContent ? (
            <>
              <div
                className="preview-top"
                style={{ background: modalContent.color, color: modalContent.ink }}
              >
                <span id="brand">{modalContent.brand}</span>
                <DialogClose asChild>
                  <Button type="button" variant="ghost" autoFocus aria-label="Close">
                    ×
                  </Button>
                </DialogClose>
              </div>
              <div id="inside">
                <DialogTitle>{modalContent.title}</DialogTitle>
                <DialogDescription>{modalContent.description}</DialogDescription>
                {modalContent.rows.map(([label, value]) => (
                  <div className="entry" key={label}>
                    <span>{label}</span>
                    <small>{value}</small>
                  </div>
                ))}
                {modalContent.action}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
