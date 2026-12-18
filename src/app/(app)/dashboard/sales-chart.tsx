"use client";

import { useEffect, useRef, useState } from "react";
import { taka } from "@/lib/format";

type Trend = { outlet: string; days: { date: string; netSales: number }[] }[];

const H = 240;
const PAD = { top: 12, right: 0, bottom: 28, left: 56 };

/** Round the top of the axis up to 1, 2 or 5 × a power of ten so gridlines land on readable numbers. */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

const short = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const compact = (n: number) =>
  n >= 1000
    ? `${(n / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1 })}k`
    : String(n);

/**
 * Net sales per day across all outlets. The selected day is the one bar in the accent; hovering a day shows how
 * each outlet contributed. Returns are subtracted, so a day can be lower than its receipts suggest.
 */
export function SalesChart({
  trend,
  selected,
}: {
  trend: Trend;
  selected: string;
}) {
  const days =
    trend[0]?.days.map((d, i) => ({
      date: d.date,
      total: trend.reduce((n, o) => n + o.days[i].netSales, 0),
    })) ?? [];
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the real pixel width (not a scaled viewBox) so labels stay 11px at any card width.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(([e]) =>
      setW(Math.round(e.contentRect.width)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const max = niceMax(Math.max(...days.map((d) => d.total), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(days.length, 1);
  const bar = Math.min(40, slot * 0.6);
  const y = (v: number) => PAD.top + plotH - (Math.max(0, v) / max) * plotH;
  const labelEvery = days.length > 14 ? Math.ceil(days.length / 7) : 1;
  const sel = days.findIndex((d) => d.date === selected);
  // Hovered day, else the selected day if it had sales, else the whole period.
  const focus = hover ?? (sel >= 0 && days[sel].total !== 0 ? sel : null);
  const head =
    focus === null
      ? { label: `${short(days[0]?.date ?? selected)} to ${short(days.at(-1)?.date ?? selected)}`, total: days.reduce((n, d) => n + d.total, 0), per: trend.map((o) => o.days.reduce((n, d) => n + d.netSales, 0)) }
      : { label: short(days[focus].date), total: days[focus].total, per: trend.map((o) => o.days[focus].netSales) };

  return (
    <div>
      <div className="mb-4 flex min-h-12 flex-wrap items-end gap-x-6 gap-y-1">
        <div>
          <p className="text-sm text-ink-2">{head.label}</p>
          <p className="text-2xl font-medium tnum">{taka(head.total)}</p>
        </div>
        {trend.map((o, i) => (
          <div key={o.outlet} className="text-sm">
            <p className="text-ink-3">{o.outlet.replace(" Outlet", "")}</p>
            <p className="tnum">{taka(head.per[i])}</p>
          </div>
        ))}
      </div>
      <div ref={box}>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block"
          role="img"
          aria-label="Net sales per day"
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(max * t)}
                y2={y(max * t)}
                className="stroke-ink/8"
                strokeDasharray={t === 0 ? undefined : "2 4"}
              />
              <text
                x={PAD.left - 10}
                y={y(max * t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-ink-3 font-mono text-[11px]"
              >
                {compact(max * t)}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            const top = y(d.total);
            const active = d.date === selected;
            return (
              <g key={d.date} onMouseEnter={() => setHover(i)}>
                <rect
                  x={PAD.left + slot * i}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                />
                <rect
                  x={cx - bar / 2}
                  y={top}
                  width={bar}
                  height={Math.max(0, PAD.top + plotH - top)}
                  rx={Math.min(4, bar / 4)}
                  className={
                    active
                      ? "fill-accent"
                      : hover === i
                        ? "fill-ink/35"
                        : "fill-ink/15"
                  }
                  style={{ transition: "fill 120ms var(--ease-out)" }}
                />
                {i % labelEvery === 0 && (
                  <text
                    x={cx}
                    y={H - 8}
                    textAnchor="middle"
                    className={
                      active
                        ? "fill-ink font-mono text-[11px]"
                        : "fill-ink-3 font-mono text-[11px]"
                    }
                  >
                    {short(d.date)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
