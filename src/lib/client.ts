"use client";

import { useCallback, useEffect, useState } from "react";

/** fetch wrapper for our JSON API: throws Error(message from the API) on failure, sends to /login on 401. */
export async function api<T = unknown>(url: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  // Session expired: a full page load (not router.push) drops every bit of the old user's client state.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (res.status === 401 && !url.startsWith("/api/auth/login")) window.location.href = "/login";
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Loads a URL (null = don't load yet). Re-loads when the URL changes or reload() is called. */
export function useApi<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data?: T; error?: string }>({ url: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    api<T>(url).then(
      (data) => !cancelled && setState({ url, data }),
      (e: Error) => !cancelled && setState({ url, error: e.message }),
    );
    return () => {
      cancelled = true;
    };
  }, [url, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const fresh = state.url === url;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, loading: !!url && !fresh, reload, stale: state.data };
}

/** Random id for idempotent POSTs (sale requestId). */
export const newRequestId = () => crypto.randomUUID();
