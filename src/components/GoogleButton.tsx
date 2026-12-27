"use client";

import { buttonClass } from "@/components/ui";

/** "Continue with Google": signs in or up and connects Gmail in one Google approval. */
export function GoogleButton({ test = false, next, label = "Continue with Google" }: { test?: boolean; next?: string; label?: string }) {
  const go = () => {
    const q = new URLSearchParams({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (test) q.set("test", "1");
    if (next) q.set("next", next);
    window.location.href = `/api/gmail/signin?${q}`;
  };
  return (
    <button type="button" onClick={go} className={`${buttonClass.secondary} w-full !py-3.5 text-base`}>
      <GoogleG />{label}
    </button>
  );
}

export function OrDivider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-slate-400" aria-hidden="true">
      <span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

export function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5 rounded-full bg-white p-0.5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
