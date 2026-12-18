import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-1";

export function Button({ variant = "primary", className, ...p }: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium whitespace-nowrap transition-colors duration-150 ease-out active:translate-y-px disabled:pointer-events-none disabled:opacity-50",
        focus,
        variant === "primary" && "bg-ink text-white hover:bg-neutral-700",
        variant === "secondary" && "border border-line bg-card text-ink hover:bg-raised",
        variant === "ghost" && "text-ink-2 hover:bg-raised hover:text-ink",
        variant === "danger" && "bg-bad text-white hover:bg-red-700",
        className,
      )}
    />
  );
}

const control = "h-9 rounded-lg border border-line bg-card px-3 text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-ink/40 focus-visible:ring-2 focus-visible:ring-ink/15 outline-none disabled:bg-raised";

export function Input({ className, ...p }: ComponentProps<"input">) {
  return <input {...p} className={cx(control, "w-full", className)} />;
}

export function Select({ className, ...p }: ComponentProps<"select">) {
  return <select {...p} className={cx(control, "pr-8", className)} />;
}

export function Textarea({ className, ...p }: ComponentProps<"textarea">) {
  return <textarea {...p} className={cx(control, "h-auto w-full py-2", className)} />;
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={cx("block space-y-1.5 text-sm", className)}>
      <span className="text-ink-2">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx("rounded-xl border border-line bg-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-12 items-center justify-between gap-4 border-b border-line px-5 py-3">
          <h2 className="text-sm font-medium">{title}</h2>
          {actions}
        </header>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export function PageTitle({ children, sub, actions }: { children: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">{children}</h1>
        {sub && <p className="mt-1 text-sm text-ink-2">{sub}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

const tones = {
  gray: "bg-raised text-ink-2",
  green: "bg-green-50 text-green-800",
  amber: "bg-amber-50 text-amber-900",
  red: "bg-red-50 text-red-800",
  accent: "bg-accent-soft text-accent",
};
export function Badge({ tone = "gray", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={cx("inline-flex h-5 items-center rounded-md px-1.5 text-xs whitespace-nowrap", tones[tone])}>{children}</span>;
}

export function Alert({ tone = "red", children }: { tone?: "red" | "green" | "amber"; children: ReactNode }) {
  if (!children) return null;
  return (
    <div role={tone === "red" ? "alert" : "status"} className={cx("rounded-lg px-3 py-2 text-sm", tones[tone])}>
      {children}
    </div>
  );
}

/** Table with consistent cell spacing; numbers columns use className="num". */
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("overflow-x-auto", className)}>
      <table className="w-full text-sm [&_.num]:text-right [&_.num]:whitespace-nowrap [&_.num]:tnum [&_td]:h-10 [&_td]:px-4 [&_td]:py-2 [&_th]:h-9 [&_th]:px-4 [&_th]:text-left [&_th]:text-xs [&_th]:font-normal [&_th]:text-ink-3 [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:hover]:bg-page">
        {children}
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-ink-3">{children}</p>;
}

export function Pager({ page, pages, total, onPage, noun = "rows" }: { page: number; pages: number; total: number; onPage: (p: number) => void; noun?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-xs text-ink-3">
      <span className="tnum">
        {total} {total === 1 ? noun.replace(/s$/, "") : noun}
        {pages > 1 && ` · page ${page} of ${pages}`}
      </span>
      {pages > 1 && (
        <div className="flex gap-2">
          <Button variant="secondary" className="h-8 px-3" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <Button variant="secondary" className="h-8 px-3" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

/** Signature detail: a variant shown like a garment tag — colour dot + size, SKU in mono beside it. */
const SWATCH: Record<string, string> = {
  black: "#1c1c1c", white: "#f5f5f4", navy: "#1e2a4a", maroon: "#6b1f2a", olive: "#6b6b3a", blue: "#3a5a8c",
  "off-white": "#efeadf", "sky blue": "#8fb8de", grey: "#8a8a8a", beige: "#d8c8a8",
};
export function VariantTag({ color, size, sku }: { color: string; size: string; sku?: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-line bg-card px-2 text-xs text-ink-2">
        <span className="size-2.5 rounded-full border border-black/15" style={{ background: SWATCH[color.toLowerCase()] ?? "#d4d4d4" }} />
        {color} · {size}
      </span>
      {sku && <span className="font-mono text-xs text-ink-3">{sku}</span>}
    </span>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-xl border border-line bg-card px-5 py-4">
      <p className="text-sm text-ink-2">{label}</p>
      <p className={cx("mt-2 text-[28px] leading-none font-medium tnum", tone === "bad" && "text-bad", tone === "good" && "text-good")}>{value}</p>
      {sub && <p className="mt-2 text-xs text-ink-3">{sub}</p>}
    </div>
  );
}
