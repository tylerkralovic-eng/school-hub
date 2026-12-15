"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/Icon";

/** Four destinations: Today, To-do, Calendar, Family. Everything else lives under Family. */
const tabs: { href: string; label: string; icon: IconName; also?: string[] }[] = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/tasks", label: "To-do", icon: "task" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
  { href: "/family", label: "Family", icon: "family", also: ["/points", "/inbox", "/settings", "/connections", "/checkin"] },
];

function isActive(pathname: string, t: (typeof tabs)[number]) {
  if (t.href === "/") return pathname === "/";
  return [t.href, ...(t.also ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ivory/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg md:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {tabs.map((t) => {
          const active = isActive(pathname, t);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={active ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[12px] ${active ? "font-bold text-forest" : "font-semibold text-muted"}`}>
                <span className={`flex h-8 w-14 items-center justify-center rounded-full ${active ? "bg-mist" : ""}`}>
                  <Icon name={t.icon} className="h-[22px] w-[22px]" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function TopNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="hidden md:block">
      <ul className="flex gap-1">
        {tabs.map((t) => {
          const active = isActive(pathname, t);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={active ? "page" : undefined} className={`flex min-h-10 items-center gap-1.5 rounded-[12px] px-3 text-sm font-bold transition-colors ${active ? "bg-forest text-ivory" : "text-muted hover:bg-mist hover:text-forest"}`}>
                <Icon name={t.icon} className="h-4 w-4" />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
