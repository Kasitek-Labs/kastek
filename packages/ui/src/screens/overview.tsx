import * as React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";

/**
 * Shared Overview screen (Plan 02 whole-frontend extraction).
 * One dashboard composition for Lab and production: adapters supply
 * activity series, highlights, attention items, campaigns, stats, and
 * quick actions (simulation fixtures in Lab, real APIs in production).
 * Date-range and metric state live here; data refetching stays with the
 * adapter via onDaysChange.
 */

export type OverviewActivityOption = {
  key: string;
  label: string;
  format: "count" | "percent" | "seconds";
  series: (number | null)[];
};

export type OverviewHighlight = {
  label: string;
  value: string;
  delta?: string;
  kind: "line" | "dots" | "bars";
  href?: string;
};

export type OverviewAttentionItem = {
  icon: React.ReactNode;
  title: string;
  count: number;
  href: string;
  action: string;
};

export type OverviewCampaignRow = {
  id: string;
  name: string;
  template: string;
  deliveredLabel: string;
  statusLabel: string;
};

export type OverviewStat = {
  label: string;
  value: string | number;
  href?: string;
};

export type OverviewQuickAction = {
  label: string;
  icon: React.ReactNode;
  href: string;
};

export type OverviewChannelRow = { label: string; value: string; pct: number };
export type OverviewMixSegment = { label: string; value: number; color: string };

function formatActivityValue(value: number, format: string) {
  if (format === "percent") return `${value}%`;
  if (format === "seconds") return `${value}s`;
  return value.toLocaleString();
}

function ActivityChart({ series, format }: { series: (number | null)[]; format: string }) {
  const width = 680;
  const height = 190;
  const padding = { left: 36, right: 16, top: 16, bottom: 24 };
  const observed = series.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const max = Math.max(1, ...observed);
  const x = (index: number) =>
    padding.left +
    (index / Math.max(series.length - 1, 1)) * (width - padding.left - padding.right);
  const y = (value: number) =>
    padding.top + (1 - value / max) * (height - padding.top - padding.bottom);

  const segments: string[][] = [];
  let segment: string[] = [];
  series.forEach((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      if (segment.length) segments.push(segment);
      segment = [];
      return;
    }
    segment.push(`${x(index)},${y(value)}`);
  });
  if (segment.length) segments.push(segment);
  const area = segments
    .map((seg) => `${seg[0]} ${seg.join(" ")} ${seg[seg.length - 1].split(",")[0]},${height - padding.bottom}`)
    .join(" ");

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="lab-chart-svg" role="img" aria-label="Activity trend">
        {[0, 0.25, 0.5, 0.75, 1].map((step) => (
          <g key={step}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={y(step * max)}
              y2={y(step * max)}
              stroke="var(--line)"
              strokeDasharray="3 4"
            />
            <text x="0" y={y(step * max) + 4} fontSize="10" fill="var(--ink-3)">
              {formatActivityValue(Math.round(step * max), format)}
            </text>
          </g>
        ))}
        {segments.map((seg, i) => (
          <g key={i}>
            <polygon
              points={`${seg[0]} ${seg.join(" ")} ${seg[seg.length - 1].split(",")[0]},${height - padding.bottom}`}
              fill="var(--brand-soft)"
              opacity="0.8"
            />
            <polyline points={seg.join(" ")} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}
        {series.map((value, index) =>
          typeof value === "number" && Number.isFinite(value) ? (
            <circle key={index} cx={x(index)} cy={y(value)} r="2" fill="var(--surface)" stroke="var(--brand)" strokeWidth="1.5">
              <title>{formatActivityValue(value, format)}</title>
            </circle>
          ) : null,
        )}
      </svg>
      <div className="flex justify-between pl-9 text-[10px] text-muted-foreground">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
      {area ? null : null}
    </div>
  );
}

function MiniChart({ kind }: { kind: "line" | "dots" | "wave" | "bars" }) {
  if (kind === "dots") {
    return (
      <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 9 }).map((_, row) =>
          Array.from({ length: 24 }).map((__, col) => (
            <circle
              key={`${row}-${col}`}
              cx={6 + col * 8}
              cy={6 + row * 4.2}
              r={1.6}
              fill="var(--brand)"
              opacity={0.18 + ((row + col) % 5) * 0.16}
            />
          )),
        )}
      </svg>
    );
  }
  if (kind === "bars") {
    const bars = [14, 22, 18, 29, 24, 34, 28, 38, 31, 40, 35, 26];
    return (
      <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
        {bars.map((height, index) => (
          <rect key={index} x={6 + index * 16} y={46 - height} width={9} height={height} rx={3} fill="var(--brand)" opacity={0.45 + (index % 4) * 0.15} />
        ))}
      </svg>
    );
  }
  const path =
    kind === "wave"
      ? "M2 34 C 24 10, 42 42, 64 28 S 104 6, 126 24 S 168 40, 198 14"
      : "M2 38 L 22 30 L 42 33 L 62 22 L 82 26 L 102 17 L 122 21 L 142 12 L 162 16 L 182 8 L 198 10";
  return (
    <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`mini-${kind}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L 198 46 L 2 46 Z`} fill={`url(#mini-${kind})`} />
      <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Donut({ segments }: { segments: OverviewMixSegment[] }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
      <circle cx="46" cy="46" r={radius} fill="none" stroke="rgba(17,19,23,0.08)" strokeWidth="13" />
      {segments.map((segment) => {
        const length = (segment.value / total) * circumference;
        const dash = `${length} ${circumference - length}`;
        const element = (
          <circle
            key={segment.label}
            cx="46"
            cy="46"
            r={radius}
            fill="none"
            stroke={segment.color}
            strokeWidth="13"
            strokeDasharray={dash}
            strokeDashoffset={-offset}
            transform="rotate(-90 46 46)"
            strokeLinecap="butt"
          />
        );
        offset += length;
        return element;
      })}
    </svg>
  );
}

export function OverviewScreen({
  title,
  days,
  onDaysChange,
  highlights = [],
  activityOptions = [],
  activityState = "ready",
  onRetryActivity,
  activityEmptyTitle = "No activity yet",
  attention,
  channels,
  mix,
  stats,
  campaigns,
  campaignsHref,
  campaignHref,
  quickActions,
  reportHref,
  activityFooter,
  onNavigateItem,
}: {
  title?: string;
  days: string;
  onDaysChange: (days: string) => void;
  highlights?: OverviewHighlight[];
  activityOptions?: OverviewActivityOption[];
  activityState?: "ready" | "loading" | "error" | "empty";
  onRetryActivity?: () => void;
  activityEmptyTitle?: string;
  attention?: OverviewAttentionItem[];
  channels?: OverviewChannelRow[];
  mix?: OverviewMixSegment[];
  stats?: OverviewStat[];
  campaigns?: OverviewCampaignRow[];
  campaignsHref?: string;
  campaignHref?: (id: string) => string;
  quickActions?: OverviewQuickAction[];
  reportHref?: string;
  activityFooter?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
}) {
  const [activityKey, setActivityKey] = React.useState<string>(activityOptions[0]?.key ?? "messages");
  const selectedActivity =
    activityOptions.find((option) => option.key === activityKey) ?? activityOptions[0];

  function nav(href: string) {
    return (event: React.MouseEvent) => {
      if (!onNavigateItem) return;
      event.preventDefault();
      onNavigateItem(href);
    };
  }

  const hasObserved = selectedActivity?.series.some((v) => typeof v === "number" && Number.isFinite(v));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {title ? <h1 className="lab-page-title">{title}</h1> : <span aria-hidden="true" />}
        <Select value={days} onValueChange={onDaysChange}>
          <SelectTrigger className="h-9 w-40" aria-label="Overview date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {highlights.length ? (
        <div className="lab-kpi-grid">
          {highlights.map((kpi) => {
            const card = (
              <>
                <h3>{kpi.label}</h3>
                <span className="kpi-value">{kpi.value}</span>
                {kpi.delta ? <span className="kpi-delta">{kpi.delta}</span> : null}
                <MiniChart kind={kpi.kind} />
              </>
            );
            return kpi.href ? (
              <a key={kpi.label} href={kpi.href} onClick={nav(kpi.href)} className="lab-glass-card">
                {card}
              </a>
            ) : (
              <div key={kpi.label} className="lab-glass-card">
                {card}
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="lab-overview-cards lab-overview-row-main">
        <section className="lab-glass-card">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h3>Activity</h3>
            {activityOptions.length > 1 ? (
              <Select value={selectedActivity?.key} onValueChange={setActivityKey}>
                <SelectTrigger className="h-8 w-48 text-xs" aria-label="Overview activity metric">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activityOptions.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </header>
          <div className="mt-3">
            {activityState === "loading" ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
            ) : activityState === "error" ? (
              <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center">
                <p className="text-sm text-muted-foreground">Activity unavailable</p>
                {onRetryActivity ? (
                  <button type="button" onClick={onRetryActivity} className="lab-glass-btn inline-flex min-h-7 items-center rounded-md px-2 text-[11px] text-[var(--brand)]">
                    Try again
                  </button>
                ) : null}
              </div>
            ) : selectedActivity && hasObserved ? (
              <>
                <ActivityChart series={selectedActivity.series} format={selectedActivity.format} />
                {activityFooter}
                {reportHref ? (
                  <div className="mt-2 flex justify-end">
                    <a href={reportHref} onClick={nav(reportHref)} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                      View report
                    </a>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex min-h-40 items-center justify-center">
                <p className="text-sm text-muted-foreground">{activityEmptyTitle}</p>
              </div>
            )}
          </div>
        </section>

        {attention ? (
          <section className="lab-glass-card">
            <h3>Needs attention</h3>
            <div>
              {attention.map((item) => (
                <div key={item.title} className="flex min-h-[56px] items-center gap-3 border-b border-[var(--lab-line)] py-2.5 last:border-0">
                  <span className="lab-glass-chip grid size-8 shrink-0 place-items-center rounded-full text-[var(--brand)]">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] font-medium">{item.title}</span>
                  <span className="text-base font-semibold tabular-nums">{item.count}</span>
                  <a href={item.href} onClick={nav(item.href)} className="lab-glass-btn inline-flex min-h-7 shrink-0 items-center rounded-md px-2 text-[11px] text-[var(--brand)]">
                    {item.action}
                  </a>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {channels || mix || stats ? (
        <div className="lab-overview-cards lab-overview-row-three">
          {channels ? (
            <section className="lab-glass-card">
              <h3>Top channels</h3>
              <div className="mt-3 space-y-2.5">
                {channels.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--ink-2)]">{row.label}</span>
                      <span className="font-semibold tabular-nums">{row.value}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--lab-line)]">
                      <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${row.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {mix ? (
            <section className="lab-glass-card">
              <h3>Campaign mix</h3>
              <div className="mt-3 flex items-center gap-4">
                <Donut segments={mix} />
                <div className="space-y-1.5 text-xs">
                  {mix.map((row) => (
                    <div key={row.label} className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: row.color }} />
                      <span className="text-[var(--ink-2)]">{row.label}</span>
                      <strong className="ml-auto tabular-nums">{row.value}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {stats ? (
            <section className="lab-glass-card">
              <h3>Workspace</h3>
              <div className="mt-2">
                {stats.map((row) => {
                  const inner = (
                    <>
                      <span>{row.label}</span>
                      <strong className="text-base font-semibold text-foreground">{row.value}</strong>
                    </>
                  );
                  const cls = "flex min-h-[44px] items-center justify-between gap-4 border-b border-[var(--lab-line)] text-[13px] text-[var(--ink-2)] last:border-0 hover:text-foreground";
                  return row.href ? (
                    <a key={row.label} href={row.href} onClick={nav(row.href)} className={cls}>
                      {inner}
                    </a>
                  ) : (
                    <div key={row.label} className={cls}>
                      {inner}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {campaigns ? (
        <div className="lab-overview-cards">
          <section className="lab-glass-card">
            <header className="flex items-center justify-between">
              <h3>Recent campaigns</h3>
              {campaignsHref ? (
                <a href={campaignsHref} onClick={nav(campaignsHref)} className="text-[11px] text-muted-foreground hover:text-foreground">
                  View all
                </a>
              ) : null}
            </header>
            <div className="lab-data-table-wrap mt-2">
              <table className="lab-data-table min-w-[520px]">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Template</th>
                    <th>Delivered</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((campaign) => {
                    const href = campaignHref?.(campaign.id);
                    return (
                      <tr key={campaign.id}>
                        <td>
                          {href ? (
                            <a href={href} onClick={nav(href)} className="lab-cell-title hover:text-[var(--brand)]">
                              {campaign.name}
                            </a>
                          ) : (
                            <span className="lab-cell-title">{campaign.name}</span>
                          )}
                        </td>
                        <td className="text-xs text-muted-foreground">{campaign.template}</td>
                        <td className="lab-cell-num">{campaign.deliveredLabel}</td>
                        <td><span className="lab-pill" data-tone="neutral">{campaign.statusLabel}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!campaigns.length ? (
                <p className="p-5 text-sm text-muted-foreground">No campaigns yet</p>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      {quickActions?.length ? (
        <div className="lab-overview-cards">
          <section className="lab-glass-card">
            <header className="flex items-center justify-between">
              <h3>Quick access</h3>
              {reportHref ? (
                <a href={reportHref} onClick={nav(reportHref)} className="text-[11px] text-muted-foreground hover:text-foreground">
                  View report
                </a>
              ) : null}
            </header>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {quickActions.map((action) => (
                <a
                  key={action.href}
                  href={action.href}
                  onClick={nav(action.href)}
                  className={cn("lab-glass-btn flex min-h-11 items-center gap-2 rounded-md px-3 text-[13px] font-medium")}
                >
                  {action.icon}
                  <span>{action.label}</span>
                </a>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
