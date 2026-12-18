"use client";

import { Minus, Plus } from "lucide-react";

/** − [n] + stepper. Never goes below `min` (1 unless counting, where 0 is a real answer); `max` caps it (e.g. what's in stock). */
export function QtyInput({ value, onChange, max, min = 1 }: { value: number; onChange: (n: number) => void; max?: number; min?: number }) {
  return (
    <span className="inline-flex h-8 items-center rounded-lg border border-line">
      <button type="button" aria-label="Less" disabled={value <= min} onClick={() => onChange(value - 1)} className="grid h-full w-8 place-items-center text-ink-3 hover:text-ink disabled:opacity-40">
        <Minus size={14} strokeWidth={1.5} />
      </button>
      <input
        aria-label="Quantity"
        inputMode="numeric"
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ""));
          onChange(Math.min(max ?? 10_000, Math.max(min, n)));
        }}
        className="h-full w-10 border-x border-line text-center text-sm outline-none tnum"
      />
      <button type="button" aria-label="More" disabled={max !== undefined && value >= max} onClick={() => onChange(value + 1)} className="grid h-full w-8 place-items-center text-ink-3 hover:text-ink disabled:opacity-40">
        <Plus size={14} strokeWidth={1.5} />
      </button>
    </span>
  );
}
