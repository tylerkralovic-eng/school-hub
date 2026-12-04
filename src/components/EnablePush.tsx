"use client";

import { useEffect, useState } from "react";
import { pushPublicKey, savePushSubscription } from "@/app/actions/push";

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

type State = "hidden" | "offer" | "install" | "on" | "blocked";

/** Offers the pick-up reminder on this phone. On iPhone, notifications need the app on the Home Screen. */
export function EnablePush({ time = "3:00 PM", variant = "card" }: { time?: string; variant?: "card" | "row" }) {
  const [state, setState] = useState<State>("hidden");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      let dismissed = false;
      try { dismissed = variant === "card" && localStorage.getItem("sh-push-dismissed") === "1"; } catch {}
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        if (ios && !standalone && !dismissed) setState("install");
        return;
      }
      if (Notification.permission === "denied") return setState(variant === "row" ? "blocked" : "hidden");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await savePushSubscription(sub.toJSON()); return setState(variant === "row" ? "on" : "hidden"); }
      if (!dismissed) setState("offer");
    })().catch(() => {});
  }, [variant]);

  const enable = async () => {
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await pushPublicKey()) });
      const r = await savePushSubscription(sub.toJSON());
      setState(r.ok ? "on" : "offer");
    } catch {
      setState("offer");
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => { try { localStorage.setItem("sh-push-dismissed", "1"); } catch {} setState("hidden"); };

  if (state === "hidden") return null;
  if (variant === "row") {
    return (
      <div className="flex items-center justify-between gap-3 text-[15px]">
        <span>Pick-up reminder on this phone</span>
        {state === "on" ? <span className="font-semibold text-emerald-700">On</span>
          : state === "blocked" ? <span className="text-sm text-slate-500">Blocked in phone settings</span>
          : state === "install" ? <span className="text-sm text-slate-500">Add to Home Screen first</span>
          : <button type="button" onClick={enable} disabled={busy} className="rounded-xl bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white">Turn on</button>}
      </div>
    );
  }
  if (state === "on") return <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-[15px] font-semibold text-emerald-800" role="status">You&apos;ll get a reminder at {time} ✓</p>;
  if (state === "blocked") return null;
  return (
    <div className="rounded-3xl bg-indigo-50 p-4">
      <p className="text-[16px] font-semibold text-indigo-950">Get a {time} pick-up reminder</p>
      {state === "install" ? (
        <p className="mt-1 text-[15px] text-indigo-900">Tap <b>Share</b> → <b>Add to Home Screen</b>, then open School Hub from there to turn it on.</p>
      ) : (
        <button type="button" onClick={enable} disabled={busy} className="mt-3 h-11 w-full rounded-2xl bg-indigo-600 text-[15px] font-semibold text-white">{busy ? "Turning on…" : "Turn on"}</button>
      )}
      <button type="button" onClick={dismiss} className="mt-2 w-full text-sm font-medium text-indigo-700">Not now</button>
    </div>
  );
}
