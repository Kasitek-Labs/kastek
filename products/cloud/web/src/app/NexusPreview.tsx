import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Icon, type IconName } from "@kasitek-labs/ui/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  BarChart3,
  Blocks,
  Brain,
  ListChecks,
  Megaphone,
  Pause,
  PenLine,
  Telescope,
  Wallet,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import "../styles/nexus-preview.css";

/*
 * Preview line icons use the shared public Icon adapter where an exact glyph
 * exists. The remaining exact Lucide glyphs (BarChart3, Blocks, Brain,
 * ListChecks, Megaphone, Pause, PenLine, Telescope, Wallet, Workflow) are
 * absent from @kasitek-labs/ui/icons and stay local until the shared
 * supplemental export adds them; do not substitute unrelated glyphs.
 */
type PreviewIcon = { shared: IconName } | { lucide: LucideIcon };
const sharedIcon = (name: IconName): PreviewIcon => ({ shared: name });
const lucideIcon = (icon: LucideIcon): PreviewIcon => ({ lucide: icon });

function PreviewGlyph({
  icon,
  size = 15,
}: {
  icon: PreviewIcon;
  size?: number;
}) {
  if ("shared" in icon) return <Icon name={icon.shared} size={size} />;
  const Glyph = icon.lucide;
  return <Glyph size={size} aria-hidden="true" />;
}

const groups: [string, [PreviewIcon, string][]][] = [
  [
    "Agent Server",
    [
      [sharedIcon("House"), "Overview"],
      [sharedIcon("Bot"), "Agents"],
    ],
  ],
  [
    "Workspace",
    [
      [lucideIcon(Blocks), "Applications"],
      [sharedIcon("BookOpen"), "Knowledge"],
      [lucideIcon(Brain), "Memory"],
      [lucideIcon(Workflow), "Workflows"],
      [sharedIcon("ShieldCheck"), "Approvals"],
    ],
  ],
  [
    "Monitor",
    [
      [sharedIcon("Activity"), "Activity"],
      [lucideIcon(ListChecks), "Evaluations"],
      [lucideIcon(BarChart3), "Usage"],
    ],
  ],
  [
    "Manage",
    [
      [sharedIcon("CodeXml"), "Developers"],
      [sharedIcon("Settings"), "Settings"],
    ],
  ],
  [
    "Nexus",
    [
      [sharedIcon("House"), "Nexus overview"],
      [sharedIcon("Rocket"), "Deployments"],
      [lucideIcon(BarChart3), "Nexus usage"],
      [sharedIcon("Settings"), "Nexus settings"],
    ],
  ],
];

const agents = [
  {
    name: "Support Assistant",
    icon: sharedIcon("Headphones"),
    model: "GPT-4.1 mini",
    task: "Check refund eligibility",
    tool: "orders.lookup",
    result: "Order found. The return window is still open.",
  },
  {
    name: "Campaign Strategist",
    icon: lucideIcon(Megaphone),
    model: "Claude Sonnet 4",
    task: "Schedule product launch",
    tool: "campaign.schedule",
    result: "Waiting for approval before scheduling the campaign.",
  },
  {
    name: "Content Writer",
    icon: lucideIcon(PenLine),
    model: "GPT-4.1",
    task: "Prepare newsletter",
    tool: "draft.save",
    result: "Saved the newsletter as a draft for review.",
  },
  {
    name: "Research Analyst",
    icon: lucideIcon(Telescope),
    model: "Gemini 2.5 Pro",
    task: "Compare lead sources",
    tool: "analytics.query",
    result: "The analytics request timed out after 8 seconds.",
  },
];

const history = [
  21, 27, 24, 34, 30, 42, 35, 39, 28, 32, 45, 47, 41, 55, 48, 30, 39, 46, 62,
  45, 53, 51, 57, 38, 55, 68, 71, 49, 64, 58,
];
const recent = [0, 2, 1, 3, 0];
const fmt = (n: number) => n.toLocaleString("en-US");
const tones = [
  "var(--nx-green)",
  "var(--nx-purple)",
  "var(--nx-blue)",
  "var(--nx-gold)",
];

function Chart({
  values,
  small = false,
}: {
  values: number[];
  small?: boolean;
}) {
  const id = useId();
  const max = Math.max(...values);
  const min = small ? Math.min(...values) : 0;
  const ceiling = small ? max : Math.ceil(max / 40) * 40;
  const points = values.map((v, i) => [
    (i * 600) / (values.length - 1),
    184 - ((v - min) * 176) / Math.max(1, ceiling - min),
  ]);
  const line = "M" + points.map(([x, y]) => x + "," + y).join(" L");
  const end = points[points.length - 1];
  return (
    <div className={small ? "nx-spark" : "nx-graph"} aria-hidden="true">
      {!small &&
        [0, 1, 2, 3, 4].map((i) => (
          <div
            className="nx-gridline"
            key={i}
            style={{ top: (8 + i * 44) / 1.92 + "%" }}
          >
            <span>{(ceiling * (4 - i)) / 4}</span>
          </div>
        ))}
      <svg viewBox="0 0 600 192" preserveAspectRatio="none">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".23" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        <path fill={`url(#${id})`} d={line + " L600,192 H0 Z"} />
        <path
          d={line}
          fill="none"
          stroke="currentColor"
          strokeWidth={small ? 1.3 : 1.7}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {!small && (
        <>
          <i className="nx-tip" style={{ top: end[1] / 1.92 + "%" }} />
          <div className="nx-axis">
            {[0, 1, 2, 3].map((i) => {
              const offset = Math.round(((values.length - 1) * (3 - i)) / 3);
              const date = new Date();
              date.setDate(date.getDate() - offset);
              return (
                <span key={i}>
                  {offset
                    ? date.toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                      })
                    : "Today"}
                </span>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function SymbolIcon({ index }: { index: number }) {
  return (
    <span className="nx-symbol" style={{ color: tones[index] }}>
      <PreviewGlyph icon={agents[index].icon} size={15} />
    </span>
  );
}

export function NexusPreview() {
  const root = useRef<HTMLElement>(null);
  const [days, setDays] = useState(30);
  const [tick, setTick] = useState(0);
  const [light, setLight] = useState(false);
  const [paused, setPaused] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [visible, setVisible] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || paused || inspecting) return;
    const timer = window.setInterval(() => setTick((t) => (t + 1) % 60), 6000);
    return () => window.clearInterval(timer);
  }, [visible, paused, inspecting]);

  const runs = history.slice(-days);
  runs[runs.length - 1] += tick;
  const total = runs.reduce((a, b) => a + b, 0);
  let failures = Math.round((total - tick) * 0.024);
  const cost = total * 0.023;
  const counts = [0.42, 0.27, 0.18].map((weight) =>
    Math.floor((total - tick) * weight),
  );
  counts.push(total - tick - counts.reduce((a, b) => a + b, 0));
  const agentAt = (step: number) =>
    recent[((-step % recent.length) + recent.length) % recent.length];
  for (let i = 1; i <= tick; i++) {
    const index = agentAt(i);
    counts[index]++;
    if (index === 3) failures++;
  }
  const completed = total - failures - 1; // One campaign awaits approval.
  const metrics: [PreviewIcon, string, string, string, number[]?][] = [
    [sharedIcon("Activity"), "Agent runs", fmt(total), fmt(failures) + " failed", runs],
    [sharedIcon("MessagesSquare"), "Agents", "4", "4 live"],
    [
      sharedIcon("CheckCircle2"),
      "Success rate",
      ((completed * 100) / (total - 1)).toFixed(1) + "%",
      fmt(completed) + " completed",
    ],
    [
      lucideIcon(Wallet),
      "Model cost",
      "$" + cost.toFixed(2),
      fmt(total * 1840) + " tokens",
      runs.map((v, i) => v * (1 + 0.17 * Math.sin(i * 2))),
    ],
  ];
  return (
    <section
      className="nexus-demo"
      ref={root}
      data-light={light}
      aria-label="Nexus console preview"
    >
      <div className="nx-side" aria-hidden="true">
        <img
          src={`/nexus/svg/nexus-horizontal-on-${light ? "light" : "dark"}.svg`}
          alt=""
        />
        {groups.map(([title, items]) => (
          <div key={title}>
            <div className="nx-group">{title}</div>
            {items.map(([icon, label]) => (
              <div key={label} className="nx-item">
                <PreviewGlyph icon={icon} size={15} />
                {label}
                {label === "Approvals" && <span>1</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="nx-main">
        <div className="nx-top">
          <Icon name="Server" size={16} />
          <strong>Production</strong>
          <span className="nx-dot" /> <span>Sample data</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={
              paused ? "Play sample activity" : "Pause sample activity"
            }
            onClick={() => setPaused(!paused)}
          >
            {paused ? (
              <Icon name="Play" size={16} />
            ) : (
              <Pause size={16} aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={light ? "Use dark preview" : "Use light preview"}
            onClick={() => setLight(!light)}
          >
            <Icon name={light ? "Moon" : "Sun"} size={16} />
          </Button>
        </div>
        <div className="nx-body">
          <div className="nx-heading">
            <strong>Overview</strong>
            <Select
              value={String(days)}
              onValueChange={(value) => setDays(Number(value))}
            >
              <SelectTrigger aria-label="Date range" className="nx-range-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent
                position="popper"
                className={`nexus-demo nx-select-content${light ? " nx-select-light" : ""}`}
              >
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="nx-kpis">
            {metrics.map(([icon, name, value, note, series], i) => (
              <div className="nx-box" key={name}>
                <div className="nx-label">
                  <PreviewGlyph icon={icon} size={15} />
                  {name}
                </div>
                <div className="nx-value">{value}</div>
                <small>{note}</small>
                {series && (
                  <div style={{ color: tones[i] }}>
                    <Chart values={series} small />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="nx-middle">
            <div className="nx-box">
              <div className="nx-heading">
                Activity
                <small>
                  <i className="nx-dot" /> Runs
                </small>
              </div>
              <div
                role="img"
                aria-label={`Daily runs over the last ${days} days, peak ${Math.max(...runs)}, ${runs[runs.length - 1]} today`}
              >
                <Chart values={runs} />
              </div>
            </div>
            <div className="nx-box">
              <div className="nx-heading">Top agents</div>
              {agents.map((agent, i) => (
                <div className="nx-agent" key={agent.name}>
                  <SymbolIcon index={i} />
                  <div>
                    <div className="nx-heading">
                      {agent.name}
                      <span>{fmt(counts[i])}</span>
                    </div>
                    <div className="nx-track">
                      <div
                        style={{
                          width: (counts[i] / counts[0]) * 100 + "%",
                          background: tones[i],
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="nx-box nx-table">
            <div className="nx-heading">Recent runs</div>
            <div className="nx-row nx-head">
              <span>Agent</span>
              <span>Status</span>
              <span>Model</span>
              <span>Duration</span>
              <span>Started</span>
            </div>
            {recent.map((_, i) => {
              const index = agentAt(tick - i);
              const agent = agents[index];
              const status = [
                "Completed",
                "Awaiting approval",
                "Completed",
                "Failed",
              ][index];
              const duration = ["1.8s", "—", "4.2s", "8.0s"][index];
              const time = i ? i * 6 + "s ago" : "Just now";
              return (
                <Disclosure
                  key={tick - i}
                  summaryClassName="nx-row"
                  onToggle={() =>
                    setInspecting(
                      Boolean(root.current?.querySelector("details[open]")),
                    )
                  }
                  summary={
                    <>
                      <span>
                        <SymbolIcon index={index} />
                        {agent.name}
                      </span>
                      <span
                        style={{
                          color:
                            index === 1
                              ? tones[3]
                              : index === 3
                                ? "var(--nx-red)"
                                : tones[0],
                        }}
                      >
                        <i className="nx-dot" />
                        {status}
                      </span>
                      <span>{agent.model}</span>
                      <span>{duration}</span>
                      <span>{time}</span>
                    </>
                  }
                >
                  <div className="nx-trace">
                    <strong>{agent.task}</strong>
                    <span>
                      {agent.model} · {duration} · {time}
                    </span>
                    <div>
                      <code>{agent.tool}</code> {agent.result}
                    </div>
                  </div>
                </Disclosure>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
