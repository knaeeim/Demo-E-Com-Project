import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="text-center">
        <p className="font-mono text-sm text-ink-3">404</p>
        <h1 className="mt-2 text-xl font-medium">This page doesn&apos;t exist</h1>
        <Link href="/" className="mt-6 inline-block text-sm text-accent underline-offset-4 hover:underline">
          Back to Retail Ops
        </Link>
      </div>
    </main>
  );
}
