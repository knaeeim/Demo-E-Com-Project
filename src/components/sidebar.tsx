"use client";

import { ArrowLeftRight, Banknote, Boxes, LayoutDashboard, LogOut, type LucideIcon, Receipt, RotateCcw, ShoppingBag, Tag } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { cx } from "./ui";
import type { CurrentUser } from "./user-context";

type Item = { href: string; label: string; icon: LucideIcon };

function itemsFor(u: CurrentUser): Item[] {
  const outlet: Item[] = [
    { href: "/pos", label: "New sale", icon: ShoppingBag },
    { href: "/sales", label: "Sales", icon: Receipt },
    { href: "/returns", label: "Returns", icon: RotateCcw },
    { href: "/stock", label: "Stock", icon: Boxes },
    { href: "/transfers", label: "Transfers", icon: ArrowLeftRight },
    { href: "/cash", label: "Close the day", icon: Banknote },
  ];
  if (u.role === "OWNER") return [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }, ...outlet, { href: "/products", label: "Products", icon: Tag }];
  if (u.location?.type === "WAREHOUSE")
    return [
      { href: "/transfers", label: "Transfers", icon: ArrowLeftRight },
      { href: "/stock", label: "Stock", icon: Boxes },
    ];
  return outlet;
}

export function Sidebar({ user }: { user: CurrentUser }) {
  const path = usePathname();
  const router = useRouter();
  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-line bg-card px-3 py-5">
      <div className="px-2">
        <p className="text-base font-semibold">Retail Ops</p>
        <p className="mt-1 truncate text-xs text-ink-3">{user.location?.name ?? "All locations"}</p>
      </div>

      <nav className="mt-6 flex flex-col gap-0.5">
        {itemsFor(user).map(({ href, label, icon: Icon }) => {
          const active = path === href || path.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm transition-colors",
                active ? "bg-raised font-medium text-ink" : "text-ink-2 hover:bg-raised hover:text-ink",
              )}
            >
              <Icon size={16} strokeWidth={1.5} className={active ? "text-ink" : "text-ink-3"} />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto border-t border-line px-2 pt-4">
        <p className="truncate text-sm">{user.name}</p>
        <p className="text-xs text-ink-3">{user.role === "OWNER" ? "Owner" : "Manager"}</p>
        <button
          onClick={async () => {
            await api("/api/auth/logout", {});
            router.replace("/login");
            router.refresh();
          }}
          className="mt-3 flex h-8 items-center gap-2 rounded-md text-sm text-ink-2 transition-colors hover:text-ink"
        >
          <LogOut size={16} strokeWidth={1.5} className="text-ink-3" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
