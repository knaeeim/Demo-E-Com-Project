"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/client";

const DEMO = [
  { email: "owner@retail.test", label: "Owner" },
  { email: "dhanmondi@retail.test", label: "Dhanmondi" },
  { email: "gulshan@retail.test", label: "Gulshan" },
  { email: "uttara@retail.test", label: "Uttara" },
  { email: "wh@retail.test", label: "Warehouse" },
];

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/login", { email, password });
      router.replace("/");
      router.refresh(); // re-render server components with the new session cookie
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Alert>{error}</Alert>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? "Signing in" : "Sign in"}
        </Button>
      </form>

      <div className="mt-10 border-t border-line pt-6">
        <p className="text-xs text-ink-3">Demo accounts, password password123</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {DEMO.map((d) => (
            <button
              key={d.email}
              type="button"
              onClick={() => {
                setEmail(d.email);
                setPassword("password123");
              }}
              className="h-7 rounded-md border border-line bg-card px-2.5 text-xs text-ink-2 transition-colors hover:bg-raised hover:text-ink"
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
