import { formatNumber } from "@/shared/lib/format";

export function formatActivityValue(value: number, format: string) {
  if (format === "percent") return `${value}%`;
  if (format === "seconds") return `${value}s`;
  return formatNumber(value);
}

export function ActivityChart({
  series,
  format,
  ariaLabel = "Activity trend",
}: {
  series: readonly number[];
  format: string;
  ariaLabel?: string;
}) {
  const width = 680;
  const height = 190;
  const padding = { left: 36, right: 16, top: 16, bottom: 24 };
  const max = Math.max(1, ...series);
  const x = (index: number) =>
    padding.left +
    (index / Math.max(series.length - 1, 1)) * (width - padding.left - padding.right);
  const y = (value: number) =>
    padding.top + (1 - value / max) * (height - padding.top - padding.bottom);
  const points = series.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const area = `${padding.left},${height - padding.bottom} ${points} ${width - padding.right},${height - padding.bottom}`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="lab-chart-svg"
        role="img"
        aria-label={ariaLabel}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => (
          <g key={step}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={y(step * max)}
              y2={y(step * max)}
              stroke="var(--kt-line)"
              strokeDasharray="3 4"
            />
            <text x="0" y={y(step * max) + 4} fontSize="10" fill="color-mix(in srgb, var(--kt-muted) 78%, transparent)">
              {formatActivityValue(Math.round(step * max), format)}
            </text>
          </g>
        ))}
        <polygon points={area} fill="var(--kt-soft)" opacity="0.8" />
        <polyline
          points={points}
          fill="none"
          stroke="var(--kt-accent)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {series.map((value, index) => (
          <circle
            key={index}
            cx={x(index)}
            cy={y(value)}
            r="2"
            fill="var(--kt-surface)"
            stroke="var(--kt-accent)"
            strokeWidth="1.5"
          >
            <title>{formatActivityValue(value, format)}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between pl-9 text-[10px] text-muted-foreground">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function MiniChart({ kind }: { kind: "line" | "dots" | "wave" | "bars" }) {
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
              fill="var(--kt-accent)"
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
          <rect
            key={index}
            x={6 + index * 16}
            y={46 - height}
            width={9}
            height={height}
            rx={3}
            fill="var(--kt-accent)"
            opacity={0.45 + (index % 4) * 0.15}
          />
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
          <stop offset="0%" stopColor="var(--kt-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--kt-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L 198 46 L 2 46 Z`} fill={`url(#mini-${kind})`} />
      <path d={path} fill="none" stroke="var(--kt-accent)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Donut({
  segments,
}: {
  segments: Array<{ value: number; color: string }>;
}) {
  const total = Math.max(
    1,
    segments.reduce((sum, segment) => sum + segment.value, 0),
  );
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
      <circle cx="46" cy="46" r={radius} fill="none" stroke="rgba(17,19,23,0.08)" strokeWidth="13" />
      {segments.map((segment, index) => {
        const length = (segment.value / total) * circumference;
        const dash = `${length} ${circumference - length}`;
        const element = (
          <circle
            key={index}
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
