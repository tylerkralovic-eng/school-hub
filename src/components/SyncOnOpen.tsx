"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { syncOnOpen } from "@/app/actions/connections";

/** Quietly checks for new school email when the app opens; refreshes if anything arrived. */
export function SyncOnOpen() {
  const router = useRouter();
  useEffect(() => {
    let last = 0;
    try { last = Number(localStorage.getItem("sh-sync") ?? 0); } catch {}
    if (Date.now() - last < 600_000) return;
    try { localStorage.setItem("sh-sync", String(Date.now())); } catch {}
    syncOnOpen().then((r) => { if (r.created) router.refresh(); }).catch(() => {});
  }, [router]);
  return null;
}
