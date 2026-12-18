import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Retail Ops" };

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  return (
    <main className="grid min-h-screen place-items-center px-6 py-12">
      <div className="w-full max-w-sm">
        <p className="text-base font-semibold">Retail Ops</p>
        <h1 className="mt-8 text-2xl font-medium tracking-tight">Sign in</h1>
        <p className="mt-1 text-sm text-ink-2">Stock, sales and cash for the warehouse and three Dhaka outlets</p>
        <LoginForm />
      </div>
    </main>
  );
}
